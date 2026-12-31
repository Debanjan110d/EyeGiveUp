import { KOKORO_VOICES, type SpeakCallbacks, type SpeakOptions, type TtsEngine, type VoiceInfo } from './types';
import { logDiagnostic } from '../offline-storage/logger';
import type { KokoroBackend } from '../types';

export const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

interface PendingGeneration {
  resolve: (buffer: ArrayBuffer) => void;
  reject: (err: Error) => void;
}

export interface KokoroLoadProgress {
  ratio: number;
  status: string;
}

const MAX_PREFETCH_ENTRIES = 4;

/**
 * Offline neural TTS engine powered by Kokoro-82M ONNX running in a dedicated Web Worker.
 * Defaults to WASM q8 to eliminate the well-known Windows WebGPU shader humming bug.
 */
export class KokoroTtsEngine implements TtsEngine {
  readonly id = 'kokoro' as const;
  readonly name = 'Kokoro-82M Neural (Offline WASM q8)';

  private worker: Worker | null = null;
  private isLoaded = false;
  private loadingPromise: Promise<void> | null = null;
  private backend: KokoroBackend = 'wasm-q8';
  private loadedBackend: KokoroBackend | null = null;
  private activeDevice = 'wasm';
  private pending = new Map<string, PendingGeneration>();
  private prefetchCache = new Map<string, ArrayBuffer>();
  private activeAudio: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private progressListener: ((p: KokoroLoadProgress) => void) | null = null;
  private requestCounter = 0;

  isAvailable(): boolean {
    return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';
  }

  setBackend(backend: KokoroBackend): void {
    if (this.backend === backend) return;
    this.backend = backend;
    // Clear cached audio & reload worker on next speak/load
    this.unload();
  }

  getLoadedState(): { loaded: boolean; device: string; backend: KokoroBackend } {
    return { loaded: this.isLoaded, device: this.activeDevice, backend: this.backend };
  }

  listVoices(): VoiceInfo[] {
    return KOKORO_VOICES;
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('../../workers/kokoro-tts.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data as
        | { type: 'load_progress'; ratio: number; status: string }
        | { type: 'loaded'; modelId: string; device: string; dtype?: string }
        | { type: 'audio'; requestId: string; wavBuffer: ArrayBuffer }
        | { type: 'error'; requestId?: string; message: string };

      if (msg.type === 'load_progress') {
        this.progressListener?.({ ratio: msg.ratio, status: msg.status });
      } else if (msg.type === 'loaded') {
        this.isLoaded = true;
        this.activeDevice = msg.device;
        this.loadedBackend = this.backend;
        this.progressListener?.({
          ratio: 1,
          status: `Ready (${msg.device.toUpperCase()} ${msg.dtype ?? ''})`.trim(),
        });
      } else if (msg.type === 'audio') {
        const req = this.pending.get(msg.requestId);
        if (req) {
          this.pending.delete(msg.requestId);
          req.resolve(msg.wavBuffer);
        }
      } else if (msg.type === 'error') {
        logDiagnostic('error', 'kokoro-tts', msg.message);
        if (msg.requestId) {
          const req = this.pending.get(msg.requestId);
          if (req) {
            this.pending.delete(msg.requestId);
            req.reject(new Error(msg.message));
          }
        }
      }
    };

    worker.onerror = (err) => {
      logDiagnostic('error', 'kokoro-tts', 'Worker crashed', err.message);
      for (const req of this.pending.values()) {
        req.reject(new Error(`Kokoro TTS worker error: ${err.message || 'unknown error'}`));
      }
      this.pending.clear();
    };

    this.worker = worker;
    return worker;
  }

  async ensureLoaded(onProgress?: (p: KokoroLoadProgress) => void): Promise<void> {
    if (this.isLoaded && this.loadedBackend === this.backend) return;
    if (onProgress) this.progressListener = onProgress;
    if (this.loadingPromise && this.loadedBackend === null) return this.loadingPromise;

    const worker = this.ensureWorker();
    const targetBackend = this.backend;

    this.loadingPromise = new Promise<void>((resolve, reject) => {
      const handleMsg = (event: MessageEvent) => {
        const msg = event.data as { type: string; device?: string; message?: string; requestId?: string };
        if (msg.type === 'loaded') {
          worker.removeEventListener('message', handleMsg);
          this.isLoaded = true;
          this.activeDevice = msg.device || 'wasm';
          this.loadedBackend = targetBackend;
          resolve();
        } else if (msg.type === 'error' && !msg.requestId) {
          worker.removeEventListener('message', handleMsg);
          this.loadingPromise = null;
          reject(new Error(msg.message || 'Failed to load Kokoro-82M model.'));
        }
      };
      worker.addEventListener('message', handleMsg);
      worker.postMessage({ type: 'load', modelId: KOKORO_MODEL_ID, backend: targetBackend });
    });

    return this.loadingPromise;
  }

  private async generateWav(text: string, voiceId: string, cacheKey?: string): Promise<ArrayBuffer> {
    if (cacheKey && this.prefetchCache.has(cacheKey)) {
      const hit = this.prefetchCache.get(cacheKey)!;
      this.prefetchCache.delete(cacheKey);
      this.prefetchCache.set(cacheKey, hit);
      return hit;
    }

    await this.ensureLoaded();
    const worker = this.ensureWorker();
    const requestId = `k-${++this.requestCounter}`;

    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      worker.postMessage({
        type: 'generate',
        requestId,
        text,
        voice: voiceId || 'af_heart',
        speed: 1.0,
      });
    });

    if (cacheKey) {
      this.prefetchCache.set(cacheKey, buffer);
      while (this.prefetchCache.size > MAX_PREFETCH_ENTRIES) {
        const oldest = this.prefetchCache.keys().next().value;
        if (!oldest) break;
        this.prefetchCache.delete(oldest);
      }
    }

    return buffer;
  }

  async prefetch(text: string, voiceId: string, cacheKey: string): Promise<void> {
    if (!this.isLoaded || !text.trim() || this.prefetchCache.has(cacheKey)) return;
    try {
      await this.generateWav(text, voiceId, cacheKey);
    } catch {
      // Non-fatal prefetch error
    }
  }

  clearPrefetch(): void {
    this.prefetchCache.clear();
  }

  async speak(options: SpeakOptions, callbacks: SpeakCallbacks): Promise<void> {
    const { text, voiceId, rate, volume, signal, cacheKey } = options;
    if (!text.trim()) {
      callbacks.onEnd?.();
      return;
    }

    const wavBuffer = await this.generateWav(text, voiceId, cacheKey);
    if (signal.aborted) return;

    const blob = new Blob([wavBuffer.slice(0)], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.preload = 'auto';
    audio.playbackRate = Math.max(0.5, Math.min(3.0, rate));
    audio.volume = Math.max(0, Math.min(1, volume));
    const audioWithPitch = audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    if ('preservesPitch' in audioWithPitch) audioWithPitch.preservesPitch = true;
    if ('webkitPreservesPitch' in audioWithPitch) audioWithPitch.webkitPreservesPitch = true;

    this.activeAudio = audio;
    this.activeObjectUrl = url;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      let rafId = 0;

      const cleanup = () => {
        if (rafId) cancelAnimationFrame(rafId);
        signal.removeEventListener('abort', onAbort);
        audio.onended = null;
        audio.onerror = null;
        audio.onplay = null;
        if (this.activeAudio === audio) this.activeAudio = null;
        if (this.activeObjectUrl === url) this.activeObjectUrl = null;
        URL.revokeObjectURL(url);
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        audio.pause();
        audio.src = '';
        cleanup();
        resolve();
      };

      signal.addEventListener('abort', onAbort, { once: true });

      const tickProgress = () => {
        if (settled || signal.aborted) return;
        const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
        const current = audio.currentTime || 0;
        if (duration > 0) {
          const ratio = Math.min(1, current / duration);
          callbacks.onWordBoundary?.({
            charIndex: Math.floor(ratio * text.length),
            charLength: 1,
            elapsedSec: current,
            totalSec: duration,
            precision: 'char-proportion',
          });
        }
        rafId = requestAnimationFrame(tickProgress);
      };

      audio.onplay = () => {
        callbacks.onStart?.();
        rafId = requestAnimationFrame(tickProgress);
      };

      audio.onended = () => {
        if (settled) return;
        settled = true;
        cleanup();
        callbacks.onEnd?.();
        resolve();
      };

      audio.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        const err = new Error('Audio playback failed for synthesized neural speech chunk.');
        callbacks.onError?.(err);
        reject(err);
      };

      void audio.play().catch((err) => {
        if (settled) return;
        settled = true;
        cleanup();
        const error = err instanceof Error ? err : new Error(String(err));
        callbacks.onError?.(error);
        reject(error);
      });
    });
  }

  setLiveRate(rate: number): void {
    if (this.activeAudio) {
      this.activeAudio.playbackRate = Math.max(0.5, Math.min(3.0, rate));
    }
  }

  setLiveVolume(volume: number): void {
    if (this.activeAudio) {
      this.activeAudio.volume = Math.max(0, Math.min(1, volume));
    }
  }

  stop(): void {
    if (this.activeAudio) {
      this.activeAudio.pause();
      this.activeAudio.src = '';
      this.activeAudio = null;
    }
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
  }

  unload(): void {
    this.stop();
    this.clearPrefetch();
    this.worker?.postMessage({ type: 'unload' });
    this.worker?.terminate();
    this.worker = null;
    this.isLoaded = false;
    this.loadedBackend = null;
    this.loadingPromise = null;
  }
}
