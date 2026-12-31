import type { ModelPackRecord, TrackingPrecision, TtsEngineId } from '../types';

export interface VoiceInfo {
  id: string;
  name: string;
  language: string;
  engine: TtsEngineId;
  quality: 'standard' | 'neural';
  localOnly: boolean;
  gender?: 'female' | 'male' | 'neutral';
  description?: string;
}

export interface SpeakCallbacks {
  onStart?: () => void;
  onWordBoundary?: (info: { charIndex: number; charLength: number; elapsedSec: number; totalSec: number; precision: TrackingPrecision }) => void;
  onEnd?: () => void;
  onError?: (err: Error) => void;
}

export interface SpeakOptions {
  text: string;
  voiceId: string;
  rate: number;
  volume: number;
  signal: AbortSignal;
  /** Optional key used by neural engines to hit a bounded prefetch cache */
  cacheKey?: string;
}

export interface TtsEngine {
  readonly id: TtsEngineId;
  readonly name: string;
  isAvailable(): boolean;
  listVoices(allowOnline?: boolean): VoiceInfo[];
  speak(options: SpeakOptions, callbacks: SpeakCallbacks): Promise<void>;
  prefetch?(text: string, voiceId: string, cacheKey: string): Promise<void>;
  clearPrefetch?(): void;
  stop(): void;
  setLiveRate?(rate: number): void;
  setLiveVolume?(volume: number): void;
}

export const KOKORO_VOICES: VoiceInfo[] = [
  { id: 'af_heart', name: 'Heart (US Female)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'female', description: 'Warm, clear narration — best for long study sessions.' },
  { id: 'af_bella', name: 'Bella (US Female)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'female', description: 'Natural, expressive American voice.' },
  { id: 'af_nicole', name: 'Nicole (US Female)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'female', description: 'Calm, even pacing for dense technical prose.' },
  { id: 'am_adam', name: 'Adam (US Male)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'male', description: 'Balanced, crisp American male narrator.' },
  { id: 'am_michael', name: 'Michael (US Male)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'male', description: 'Deep, steady academic lecture tone.' },
  { id: 'bf_emma', name: 'Emma (UK Female)', language: 'en-GB', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'female', description: 'Clear British English narration.' },
  { id: 'bm_george', name: 'George (UK Male)', language: 'en-GB', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'male', description: 'Articulate British English male voice.' },
];

export const DEFAULT_MODEL_PACKS: ModelPackRecord[] = [
  {
    id: 'kokoro-82m-q8',
    name: 'Kokoro-82M Neural TTS (English, q8)',
    engine: 'kokoro',
    type: 'tts',
    language: 'en',
    quality: 'High (Neural)',
    sizeBytes: 86 * 1024 * 1024,
    status: 'not_downloaded',
    modelVersion: '1.0-ONNX-q8',
    license: 'Apache-2.0',
    description:
      'Natural 82M-parameter neural speech synthesizer running locally via WebGPU or WebAssembly. Cached offline after one download.',
  },
  {
    id: 'whisper-tiny-en',
    name: 'Whisper Tiny (English Commands)',
    engine: 'whisper',
    type: 'asr',
    language: 'en',
    quality: 'Fast (Offline)',
    sizeBytes: 42 * 1024 * 1024,
    status: 'not_downloaded',
    modelVersion: 'onnx-community/whisper-tiny.en',
    license: 'MIT',
    description:
      'Lightweight offline speech recognizer tuned for low-latency spoken commands and barge-in interruption on laptops and tablets.',
  },
  {
    id: 'whisper-base-en',
    name: 'Whisper Base (English High Accuracy)',
    engine: 'whisper',
    type: 'asr',
    language: 'en',
    quality: 'Accurate (Offline)',
    sizeBytes: 78 * 1024 * 1024,
    status: 'not_downloaded',
    modelVersion: 'onnx-community/whisper-base.en',
    license: 'MIT',
    description:
      'Higher accuracy offline command recognizer for noisy environments. Uses more memory and CPU than Whisper Tiny.',
  },
  {
    id: 'tesseract-eng',
    name: 'Tesseract OCR (English)',
    engine: 'tesseract',
    type: 'ocr',
    language: 'en',
    quality: 'Standard OCR',
    sizeBytes: 15 * 1024 * 1024,
    status: 'not_downloaded',
    modelVersion: 'tesseract.js v6',
    license: 'Apache-2.0',
    description:
      'Downloaded automatically on demand when you run OCR on a scanned PDF page. Works offline once cached.',
  },
  {
    id: 'sherpa-hi-roadmap',
    name: 'Hindi Neural TTS Pack (Planned)',
    engine: 'sherpa-native',
    type: 'tts',
    language: 'hi',
    quality: 'Roadmap',
    sizeBytes: 64 * 1024 * 1024,
    status: 'roadmap',
    modelVersion: 'sherpa-onnx VITS (pending verification)',
    license: 'MIT / CC-BY (to verify)',
    description:
      'Architecture slot prepared for Capacitor/WASM Hindi VITS model pack. Not marked ready until tested end-to-end.',
  },
  {
    id: 'sherpa-bn-roadmap',
    name: 'Bengali Neural TTS Pack (Planned)',
    engine: 'sherpa-native',
    type: 'tts',
    language: 'bn',
    quality: 'Roadmap',
    sizeBytes: 64 * 1024 * 1024,
    status: 'roadmap',
    modelVersion: 'sherpa-onnx VITS (pending verification)',
    license: 'MIT / CC-BY (to verify)',
    description:
      'Architecture slot prepared for Capacitor/WASM Bengali VITS model pack. Not marked ready until tested end-to-end.',
  },
];
