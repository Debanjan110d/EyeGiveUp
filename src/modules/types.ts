export type BlockType =
  | 'heading'
  | 'paragraph'
  | 'list_item'
  | 'table'
  | 'code'
  | 'equation'
  | 'footnote'
  | 'header'
  | 'footer';

export interface BoundingBox {
  /** PDF viewport-normalized coordinates (0..1 relative to page width/height, origin top-left) */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WordSpan {
  index: number;
  text: string;
  startChar: number;
  endChar: number;
  /** Approximate PDF normalized box if line geometry is known */
  box?: BoundingBox;
}

export interface SentenceSpan {
  index: number;
  text: string;
  spokenText: string;
  startChar: number;
  endChar: number;
  startWordIndex: number;
  endWordIndex: number;
  words: WordSpan[];
  boxes: BoundingBox[];
}

export interface TableData {
  headers: string[];
  rows: string[][];
}

export interface StructuredBlock {
  id: string;
  pageIndex: number;
  orderIndex: number;
  type: BlockType;
  column: number;
  text: string;
  spokenText: string;
  /** Paragraph index among readable (non-header/footer) blocks on the page */
  paragraphIndex: number;
  fontSize: number;
  isBold: boolean;
  box: BoundingBox;
  textHash: string;
  sentences: SentenceSpan[];
  tableData?: TableData;
  /** Character start offset inside the page's concatenated readable text */
  pageCharStart: number;
  pageCharEnd: number;
  /** Present if extracted via local OCR */
  ocrConfidence?: number;
}

export type ExtractionStatus = 'pending' | 'extracted' | 'ocr_needed' | 'ocr_done' | 'failed';

export interface DocumentPageRecord {
  id: string; // `${documentId}:${pageIndex}`
  documentId: string;
  pageIndex: number;
  width: number;
  height: number;
  columnCount: number;
  extractedText: string;
  structuredBlocks: StructuredBlock[];
  extractionStatus: ExtractionStatus;
  hasSelectableText: boolean;
  ocrConfidence?: number;
  errorMessage?: string;
}

export interface DocumentRecord {
  id: string;
  title: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  fingerprint: string;
  importedAt: number;
  lastOpenedAt: number;
  collection: string;
  /** Total estimated word count discovered so far */
  estimatedWords: number;
  /** Last known reading progress ratio (0..1) */
  progressRatio: number;
  lastPageIndex: number;
  /** Count of pages detected as scanned / OCR-needed */
  scannedPageCount: number;
  extractionComplete: boolean;
}

export interface DocumentBlobRecord {
  documentId: string;
  blob: Blob;
}

export type TrackingPrecision = 'word-boundary' | 'char-proportion' | 'sentence';

export interface ReadingPosition {
  documentId: string;
  pageIndex: number;
  paragraphIndex: number;
  sentenceIndex: number;
  wordIndex: number;
  characterOffset: number;
  blockId: string;
  textHash: string;
  playbackTimestamp?: number;
  precision: TrackingPrecision;
  /** Last confirmed spoken word text (for "What was the last word?") */
  lastWord?: string;
  updatedAt: number;
}

export interface BookmarkRecord {
  id: string;
  documentId: string;
  title: string;
  position: ReadingPosition;
  excerpt: string;
  note: string;
  createdAt: number;
}

export interface ReadingSessionRecord {
  id: string;
  documentId: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  startPageIndex: number;
  endPageIndex: number;
  wordsReadEstimate: number;
}

export interface ModelPackRecord {
  id: string;
  name: string;
  engine: 'kokoro' | 'whisper' | 'tesseract' | 'sherpa-native';
  type: 'tts' | 'asr' | 'ocr';
  language: string;
  quality: string;
  sizeBytes: number;
  status: 'not_downloaded' | 'downloading' | 'installed' | 'error' | 'roadmap';
  installedAt?: number;
  modelVersion: string;
  license: string;
  description: string;
  errorMessage?: string;
}

export interface DiagnosticLogRecord {
  id?: number;
  timestamp: number;
  level: 'info' | 'warn' | 'error';
  scope: string;
  message: string;
  details?: string;
}

export type TtsEngineId = 'system' | 'natural' | 'kokoro';
export type KokoroBackend = 'wasm-q8' | 'webgpu-fp32';
export type AsrEngineId = 'whisper' | 'browser';
export type ListeningMode = 'manual' | 'continuous' | 'push-to-talk';
export type HighlightColor = 'red' | 'steel' | 'slate' | 'white';
export type TableReadMode = 'normal' | 'structured';
export type ThemeMode = 'dark' | 'light';

export interface AppSettings {
  theme: ThemeMode;
  highContrast: boolean;
  fontScale: number;
  ttsEngine: TtsEngineId;
  ttsVoiceId: string;
  naturalVoiceId: string;
  kokoroVoiceId: string;
  kokoroBackend: KokoroBackend;
  speechRate: number;
  volume: number;
  paragraphPauseMs: number;
  skipHeadersFooters: boolean;
  mathToSpeech: boolean;
  tableReadMode: TableReadMode;
  rewindShortSeconds: number;
  highlightEnabled: boolean;
  highlightParagraph: boolean;
  highlightSentence: boolean;
  highlightWord: boolean;
  highlightColor: HighlightColor;
  autoScroll: boolean;
  asrEngine: AsrEngineId;
  whisperModelId: 'onnx-community/whisper-tiny.en' | 'onnx-community/whisper-base.en';
  listeningMode: ListeningMode;
  bargeInEnabled: boolean;
  echoGuardEnabled: boolean;
  spokenFeedbackEnabled: boolean;
  vadSensitivity: number; // 0.1..1.0
  pushToTalkShortcut: string;
  distractionFreeDefault: boolean;
  allowOnlineVoices: boolean;
  syncServerUrl: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  highContrast: false,
  fontScale: 1,
  ttsEngine: 'system',
  ttsVoiceId: '',
  naturalVoiceId: '',
  kokoroVoiceId: 'af_heart',
  kokoroBackend: 'wasm-q8',
  speechRate: 1.0,
  volume: 1.0,
  paragraphPauseMs: 350,
  skipHeadersFooters: true,
  mathToSpeech: true,
  tableReadMode: 'structured',
  rewindShortSeconds: 10,
  highlightEnabled: true,
  highlightParagraph: true,
  highlightSentence: true,
  highlightWord: true,
  highlightColor: 'red',
  autoScroll: true,
  asrEngine: 'whisper',
  whisperModelId: 'onnx-community/whisper-tiny.en',
  listeningMode: 'manual',
  bargeInEnabled: true,
  echoGuardEnabled: true,
  spokenFeedbackEnabled: true,
  vadSensitivity: 0.45,
  pushToTalkShortcut: 'Ctrl+Shift+Space',
  distractionFreeDefault: false,
  allowOnlineVoices: false,
  syncServerUrl: '',
};

export type PlaybackState =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'seeking'
  | 'stopped'
  | 'error';

export type MicStatus =
  | 'off'
  | 'initializing'
  | 'downloading'
  | 'listening'
  | 'speech_detected'
  | 'processing'
  | 'error';
