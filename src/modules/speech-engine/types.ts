import type { ModelPackRecord, TrackingPrecision, TtsEngineId } from '../types';

export interface VoiceInfo {
  id: string;
  name: string;
  language: string;
  engine: TtsEngineId;
  quality: 'standard' | 'neural';
  localOnly: boolean;
  gender?: 'female' | 'male' | 'neutral';
  grade?: string;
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

/**
 * Curated Kokoro-82M voices ordered by official upstream quality grades (kokoro-js v1.2).
 * Excluded low-grade voices like am_adam (F+) by default to keep narration comfortable.
 */
export const KOKORO_VOICES: VoiceInfo[] = [
  { id: 'af_heart', name: 'Heart (US Female)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'female', grade: 'A', description: 'Top-rated warm, clear narration for long study sessions.' },
  { id: 'af_bella', name: 'Bella (US Female)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'female', grade: 'A-', description: 'Natural, expressive American narrator.' },
  { id: 'af_nicole', name: 'Nicole (US Female)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'female', grade: 'B-', description: 'Calm, even pacing for dense textbooks.' },
  { id: 'bf_emma', name: 'Emma (UK Female)', language: 'en-GB', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'female', grade: 'B-', description: 'Clear British English academic narration.' },
  { id: 'am_michael', name: 'Michael (US Male)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'male', grade: 'C+', description: 'Steady, deep lecture tone.' },
  { id: 'am_fenrir', name: 'Fenrir (US Male)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'male', grade: 'C+', description: 'Energetic, crisp male narrator.' },
  { id: 'am_puck', name: 'Puck (US Male)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'male', grade: 'C+', description: 'Light, clear conversational tone.' },
  { id: 'af_sarah', name: 'Sarah (US Female)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'female', grade: 'C+', description: 'Neutral, clean reading voice.' },
  { id: 'af_kore', name: 'Kore (US Female)', language: 'en-US', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'female', grade: 'C+', description: 'Balanced American female narration.' },
  { id: 'bm_george', name: 'George (UK Male)', language: 'en-GB', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'male', grade: 'C', description: 'Articulate British English male voice.' },
  { id: 'bf_isabella', name: 'Isabella (UK Female)', language: 'en-GB', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'female', grade: 'C', description: 'Smooth British female reading voice.' },
  { id: 'bm_fable', name: 'Fable (UK Male)', language: 'en-GB', engine: 'kokoro', quality: 'neural', localOnly: true, gender: 'male', grade: 'C', description: 'Storytelling British male narrator.' },
];

export const DEFAULT_MODEL_PACKS: ModelPackRecord[] = [
  {
    id: 'kokoro-82m-q8',
    name: 'Kokoro-82M Neural TTS (English, WASM q8)',
    engine: 'kokoro',
    type: 'tts',
    language: 'en',
    quality: 'High (Fixed WASM q8)',
    sizeBytes: 86 * 1024 * 1024,
    status: 'not_downloaded',
    modelVersion: '1.0-ONNX-q8-wasm',
    license: 'Apache-2.0',
    description:
      'Runs on stable WASM q8 by default to eliminate the Windows WebGPU humming/distortion bug. Cached offline after one download.',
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
      'Architecture slot prepared for Capacitor/WASM Hindi VITS model pack. Note: Hindi Natural voices are already available free inside Microsoft Edge Natural Voices mode.',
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
      'Architecture slot prepared for Capacitor/WASM Bengali VITS model pack. Note: Bengali Natural voices are already available free inside Microsoft Edge Natural Voices mode.',
  },
];
