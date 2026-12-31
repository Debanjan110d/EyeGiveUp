import { parseVoiceCommand, type ParsedCommand } from '../command-interpreter/commandInterpreter';
import { EchoGuard } from './echoGuard';
import { logDiagnostic } from '../offline-storage/logger';
import type { AsrEngineId, ListeningMode, MicStatus } from '../types';

export interface VoiceControllerEvents {
  onStatusChange: (status: MicStatus, detail?: string) => void;
  onDownloadProgress: (ratio: number, status: string) => void;
  onAudioLevel: (level: number) => void;
  onTranscript: (transcript: string, command: ParsedCommand, suppressedByEcho: boolean) => void;
  onBargeInDetected: () => void;
  onError: (message: string) => void;
}

export interface VoiceConfig {
  engine: AsrEngineId;
  whisperModelId: 'onnx-community/whisper-tiny.en' | 'onnx-community/whisper-base.en';
  listeningMode: ListeningMode;
  bargeInEnabled: boolean;
  echoGuardEnabled: boolean;
  vadSensitivity: number; // 0.1..1.0
}

const TARGET_SAMPLE_RATE = 16000;
const MIN_UTTERANCE_MS = 280;
const MAX_UTTERANCE_MS = 6500;
const SILENCE_HANG_MS = 520;

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

/** Downsamples arbitrary browser AudioContext PCM (e.g. 48kHz) to 16kHz mono for Whisper. */
function downsamplePcm(chunks: Float32Array[], inputRate: number, outputRate: number): Float32Array {
  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  if (inputRate === outputRate) return merged;

  const ratio = inputRate / outputRate;
  const newLen = Math.round(merged.length / ratio);
  const result = new Float32Array(newLen);
  for (let i = 0; i < newLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(merged.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += merged[j];
      count++;
    }
    result[i] = count > 0 ? sum / count : 0;
  }
  return result;
}

/**
 * Coordinates microphone capture, hardware echo cancellation, Energy VAD,
 * off-thread Whisper ASR (100% offline after download), optional opt-in Browser
 * SpeechRecognition, EchoGuard suppression, and barge-in interruption.
 */
export class VoiceController {
  private readonly events: VoiceControllerEvents;
  private readonly echoGuard = new EchoGuard(6500);
  private config: VoiceConfig;

  private worker: Worker | null = null;
  private loadedWhisperModel = '';
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private browserRec: SpeechRecognitionInstance | null = null;

  private active = false;
  private isSpeakingTts = false;
  private pttHeld = false;

  // VAD utterance buffer state
  private inSpeech = false;
  private utteranceChunks: Float32Array[] = [];
  private speechStartMs = 0;
  private lastVoiceMs = 0;
  private preRoll: Float32Array[] = [];
  private requestCounter = 0;
  private pendingRequests = new Map<string, (text: string) => void>();
  private bargeInFiredForUtterance = false;

  constructor(config: VoiceConfig, events: VoiceControllerEvents) {
    this.config = { ...config };
    this.events = events;
  }

  updateConfig(partial: Partial<VoiceConfig>): void {
    this.config = { ...this.config, ...partial };
  }

  notifyTtsSpeaking(speaking: boolean, text?: string): void {
    this.isSpeakingTts = speaking;
    if (speaking && text) {
      this.echoGuard.recordSpokenText(text);
    }
  }

  isListening(): boolean {
    return this.active;
  }

  isWhisperLoaded(modelId?: string): boolean {
    if (!modelId) return Boolean(this.loadedWhisperModel);
    return this.loadedWhisperModel === modelId;
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('../../workers/whisper-asr.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data as
        | { type: 'load_progress'; ratio: number; status: string }
        | { type: 'loaded'; modelId: string }
        | { type: 'transcript'; requestId: string; text: string }
        | { type: 'error'; requestId?: string; message: string };

      if (msg.type === 'load_progress') {
        this.events.onDownloadProgress(msg.ratio, msg.status);
        this.events.onStatusChange('downloading', msg.status);
      } else if (msg.type === 'loaded') {
        this.loadedWhisperModel = msg.modelId;
        this.events.onDownloadProgress(1, 'Whisper model ready (offline)');
      } else if (msg.type === 'transcript') {
        const resolver = this.pendingRequests.get(msg.requestId);
        if (resolver) {
          this.pendingRequests.delete(msg.requestId);
          resolver(msg.text);
        }
      } else if (msg.type === 'error') {
        logDiagnostic('error', 'whisper-asr', msg.message);
        if (msg.requestId) {
          const resolver = this.pendingRequests.get(msg.requestId);
          if (resolver) {
            this.pendingRequests.delete(msg.requestId);
            resolver('');
          }
        } else {
          this.events.onError(msg.message);
          this.events.onStatusChange('error', msg.message);
        }
      }
    };

    this.worker = worker;
    return worker;
  }

  async preloadWhisperModel(modelId = this.config.whisperModelId): Promise<void> {
    const worker = this.ensureWorker();
    if (this.loadedWhisperModel === modelId) return;

    this.events.onStatusChange('downloading', 'Downloading offline Whisper model…');
    await new Promise<void>((resolve, reject) => {
      const onMsg = (event: MessageEvent) => {
        const msg = event.data as { type: string; modelId?: string; message?: string; requestId?: string };
        if (msg.type === 'loaded') {
          worker.removeEventListener('message', onMsg);
          this.loadedWhisperModel = msg.modelId || modelId;
          resolve();
        } else if (msg.type === 'error' && !msg.requestId) {
          worker.removeEventListener('message', onMsg);
          reject(new Error(msg.message || 'Failed to load Whisper model.'));
        }
      };
      worker.addEventListener('message', onMsg);
      worker.postMessage({ type: 'load', modelId });
    });
  }

  async start(): Promise<void> {
    if (this.active) return;

    if (this.config.engine === 'browser') {
      await this.startBrowserRecognition();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      const msg = 'Microphone access is unavailable in this browser context (requires HTTPS or localhost).';
      this.events.onError(msg);
      this.events.onStatusChange('error', msg);
      return;
    }

    try {
      this.events.onStatusChange('initializing', 'Loading speech recognizer…');
      await this.preloadWhisperModel(this.config.whisperModelId);

      this.events.onStatusChange('initializing', 'Requesting microphone permission…');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(stream);
      // ScriptProcessorNode remains widely supported across Windows Chrome/Edge & Android WebView
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);

      processor.onaudioprocess = (e) => {
        if (!this.active) return;
        const input = e.inputBuffer.getChannelData(0);
        const frame = new Float32Array(input);
        this.processAudioFrame(frame, audioCtx.sampleRate);
      };

      // Route through a zero-gain node so captured mic never plays back through speakers
      const muteGain = audioCtx.createGain();
      muteGain.gain.value = 0;
      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(audioCtx.destination);

      this.stream = stream;
      this.audioCtx = audioCtx;
      this.sourceNode = source;
      this.processorNode = processor;
      this.active = true;
      this.inSpeech = false;
      this.utteranceChunks = [];
      this.preRoll = [];
      this.events.onStatusChange('listening', 'Offline Whisper listening');
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow microphone access in your browser site settings to use voice commands.'
          : err instanceof Error
            ? err.message
            : 'Unable to start voice recognition.';
      logDiagnostic('error', 'voice-controller', message, err);
      this.stop();
      this.events.onError(message);
      this.events.onStatusChange('error', message);
    }
  }

  private processAudioFrame(frame: Float32Array, sampleRate: number): void {
    // Compute RMS energy for VAD & live UI level meter
    let sumSq = 0;
    for (let i = 0; i < frame.length; i++) sumSq += frame[i] * frame[i];
    const rms = Math.sqrt(sumSq / Math.max(1, frame.length));
    this.events.onAudioLevel(Math.min(1, rms * 8));

    // In push-to-talk mode, only capture while key/button is held
    if (this.config.listeningMode === 'push-to-talk' && !this.pttHeld) {
      if (this.inSpeech) {
        void this.flushUtterance(sampleRate);
      }
      return;
    }

    // Map sensitivity (0.1 = strict / higher threshold, 1.0 = very sensitive / lower threshold)
    const baseThreshold = 0.055 - this.config.vadSensitivity * 0.04;
    // Raise threshold slightly while TTS speaks to reduce speaker echo false triggers
    const threshold = this.isSpeakingTts ? baseThreshold * 1.45 : baseThreshold;
    const now = performance.now();

    if (rms >= threshold) {
      if (!this.inSpeech) {
        this.inSpeech = true;
        this.speechStartMs = now;
        this.bargeInFiredForUtterance = false;
        this.utteranceChunks = [...this.preRoll];
        this.events.onStatusChange('speech_detected', 'Hearing command…');
      }
      this.lastVoiceMs = now;
      this.utteranceChunks.push(frame);

      // Trigger early barge-in pause hint when sustained speech occurs over TTS
      if (
        this.isSpeakingTts &&
        this.config.bargeInEnabled &&
        !this.bargeInFiredForUtterance &&
        now - this.speechStartMs > 260
      ) {
        this.bargeInFiredForUtterance = true;
        this.events.onBargeInDetected();
      }

      if (now - this.speechStartMs >= MAX_UTTERANCE_MS) {
        void this.flushUtterance(sampleRate);
      }
    } else if (this.inSpeech) {
      this.utteranceChunks.push(frame);
      if (now - this.lastVoiceMs >= SILENCE_HANG_MS) {
        void this.flushUtterance(sampleRate);
      }
    } else {
      // Keep ~300ms pre-roll buffer so initial consonants ("stop", "pause") aren't clipped
      this.preRoll.push(frame);
      if (this.preRoll.length > 4) this.preRoll.shift();
    }
  }

  private async flushUtterance(sampleRate: number): Promise<void> {
    const chunks = this.utteranceChunks;
    const durationMs = performance.now() - this.speechStartMs;
    this.utteranceChunks = [];
    this.inSpeech = false;
    this.bargeInFiredForUtterance = false;

    if (chunks.length === 0 || durationMs < MIN_UTTERANCE_MS || !this.worker) {
      if (this.active) this.events.onStatusChange('listening', 'Offline Whisper listening');
      return;
    }

    this.events.onStatusChange('processing', 'Recognizing command…');
    const pcm16 = downsamplePcm(chunks, sampleRate, TARGET_SAMPLE_RATE);
    const requestId = `asr-${++this.requestCounter}`;

    const transcript = await new Promise<string>((resolve) => {
      this.pendingRequests.set(requestId, resolve);
      this.worker!.postMessage({ type: 'transcribe', requestId, pcm: pcm16, sampleRate: TARGET_SAMPLE_RATE }, [
        pcm16.buffer,
      ]);
      // Timeout safety so mic never gets stuck in processing state
      setTimeout(() => {
        if (this.pendingRequests.has(requestId)) {
          this.pendingRequests.delete(requestId);
          resolve('');
        }
      }, 10000);
    });

    if (transcript) {
      this.handleTranscript(transcript);
    }

    if (this.active) {
      this.events.onStatusChange('listening', 'Offline Whisper listening');
    }
  }

  private handleTranscript(raw: string): void {
    const cleaned = raw.replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim();
    if (!cleaned) return;
    const parsed = parseVoiceCommand(cleaned);
    const isEcho =
      this.config.echoGuardEnabled &&
      this.echoGuard.isLikelyEcho(cleaned, parsed);

    this.events.onTranscript(cleaned, parsed, isEcho);
  }

  setPushToTalkHeld(held: boolean): void {
    this.pttHeld = held;
    if (!held && this.inSpeech && this.audioCtx) {
      void this.flushUtterance(this.audioCtx.sampleRate);
    }
    if (this.active && this.config.listeningMode === 'push-to-talk') {
      this.events.onStatusChange(
        held ? 'speech_detected' : 'listening',
        held ? 'Push-to-talk active…' : 'Ready (hold Push-to-Talk)',
      );
    }
  }

  private async startBrowserRecognition(): Promise<void> {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      const msg = 'Browser SpeechRecognition API is not available here. Switch to Offline Whisper mode instead.';
      this.events.onError(msg);
      this.events.onStatusChange('error', msg);
      return;
    }

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-US';

    rec.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      if (last && last.isFinal && last[0]?.transcript) {
        this.handleTranscript(last[0].transcript);
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      const msg = `Browser speech recognition error: ${event.error}`;
      this.events.onError(msg);
      if (event.error === 'not-allowed') {
        this.stop();
        this.events.onStatusChange('error', 'Microphone permission denied.');
      }
    };

    rec.onend = () => {
      // Auto-restart while active
      if (this.active && this.browserRec === rec) {
        try {
          rec.start();
        } catch {
          // Ignore rapid restart error
        }
      }
    };

    this.browserRec = rec;
    this.active = true;
    try {
      rec.start();
      this.events.onStatusChange('listening', 'Browser SpeechRecognition (opt-in)');
    } catch (err) {
      this.stop();
      const msg = err instanceof Error ? err.message : 'Could not start browser speech recognition.';
      this.events.onError(msg);
      this.events.onStatusChange('error', msg);
    }
  }

  stop(): void {
    this.active = false;
    this.inSpeech = false;
    this.pttHeld = false;
    this.utteranceChunks = [];
    this.preRoll = [];

    if (this.browserRec) {
      try {
        this.browserRec.stop();
      } catch {
        // ignore
      }
      this.browserRec = null;
    }

    if (this.processorNode) {
      this.processorNode.disconnect();
      this.processorNode.onaudioprocess = null;
      this.processorNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }

    this.events.onAudioLevel(0);
    this.events.onStatusChange('off');
  }

  unloadModel(): void {
    this.stop();
    this.worker?.postMessage({ type: 'unload' });
    this.worker?.terminate();
    this.worker = null;
    this.loadedWhisperModel = '';
  }
}
