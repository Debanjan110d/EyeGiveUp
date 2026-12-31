# Architecture — EyeGiveUp (Offline Voice-Controlled PDF Reader)

## 1. High-Level Principles

1. **Offline-First & Zero-Cost:** Every core pipeline runs locally in the browser or native wrapper with zero required network calls after setup and model caching.
2. **Engine Abstraction:** TTS and ASR engines sit behind typed interfaces (`TtsEngine`, `AsrEngine`) so implementations (`SystemTtsEngine`, `KokoroTtsEngine`, `WhisperAsrEngine`, `BrowserAsrEngine`, future `SherpaOnnxNativeEngine`) can be swapped without touching UI or playback logic.
3. **Strict Separation of Concerns:** React components handle rendering and user events only. PDF processing, document structuring, TTS generation, ASR decoding, command parsing, playback state management, position tracking, and IndexedDB persistence live in standalone TypeScript modules under `src/modules/`.
4. **Honest Precision & Capabilities:** We never fabricate word-level timestamps, fake cloud sync, or hide missing models behind silent cloud fallbacks.
5. **Bounded Memory & Non-Blocking UI:** Heavy PDF extraction, neural TTS synthesis, Whisper inference, and OCR execute incrementally or inside Web Workers with cancellation (`AbortController`).

---

## 2. Directory Structure

```text
pdf-voice-companion/
├── public/
│   ├── icons/                      # PWA icons (192x192, 512x512, maskable, SVG)
│   └── models/                     # Optional user-placed local model directory
├── docs/
│   ├── ANDROID_BUILD.md            # Capacitor Android setup & APK instructions
│   └── MODELS.md                   # Offline speech model packs & licensing
├── src/
│   ├── modules/
│   │   ├── pdf-engine/             # PDF.js loader, page cache, canvas renderer, fingerprint
│   │   ├── text-extraction/        # Coordinate-aware line extraction, OCR bridge (Tesseract.js)
│   │   ├── document-structuring/   # Multi-column layout, header/footer detection, math & table parsers, sentence/word segmentation
│   │   ├── reading-engine/         # Chunk builder, navigation resolver (page/para/sentence/word/time/section)
│   │   ├── speech-engine/          # TtsEngine interface, SystemTtsEngine, KokoroTtsEngine, chunk queue & audio buffer
│   │   ├── speech-recognition/     # AsrEngine interface, AudioWorklet/VAD, WhisperAsrEngine, BrowserAsrEngine, echo guard
│   │   ├── command-interpreter/    # Local intent & slot parser, fuzzy aliases, number parser, spoken replies
│   │   ├── playback-controller/    # Central finite state machine coordinating TTS, queue, seek, barge-in, MediaSession
│   │   ├── position-tracker/       # Position model, hash verification, recovery, debounced IndexedDB persistence
│   │   ├── bookmarks/              # Bookmark CRUD & voice bookmark helpers
│   │   ├── history/                # Reading session aggregation & statistics
│   │   ├── offline-storage/        # Dexie.js schema, storage quota, persistence request, backup export/import
│   │   ├── synchronization/        # Stage 3 typed SyncAdapter interface + local-only & self-hosted stub
│   │   └── accessibility/          # Keyboard shortcuts, live-region announcements, reduced-motion helpers
│   ├── workers/
│   │   ├── kokoro-tts.worker.ts    # Off-thread Kokoro-82M neural TTS inference
│   │   └── whisper-asr.worker.ts   # Off-thread Whisper ONNX speech recognition
│   ├── stores/
│   │   └── appStore.ts             # Lightweight Zustand store bridging services to React UI
│   ├── components/
│   │   ├── Layout/                 # Desktop shell, tablet nav, top header, bottom transport bar
│   │   ├── Library/                # Document library grid/list, search, sort, collections, import dropzone
│   │   ├── Viewer/                 # Lazy PDF.js canvas viewer + synchronized highlight overlay + click-to-read
│   │   ├── DistractionFree/        # High-contrast audio-only reading view
│   │   ├── Voice/                  # Mic mode selector, live waveform/VAD indicator, transcript log, command cheat sheet
│   │   ├── Study/                  # Bookmarks panel, reading history panel, page outline/jump
│   │   ├── Settings/               # Voices & model packs, speech/reading prefs, highlights, backup, offline readiness, logs
│   │   └── Common/                 # ErrorBoundary, Toast, ConfirmModal, Skeleton
│   ├── styles/
│   │   └── index.css               # Tailwind v4 + design tokens (brutalist minimal, lime accent, light/dark themes)
│   ├── App.tsx
│   └── main.tsx
├── tests/
│   ├── command-interpreter.test.ts
│   ├── document-structuring.test.ts
│   ├── math-speech.test.ts
│   ├── position-tracker.test.ts
│   ├── reading-engine.test.ts
│   ├── echo-guard.test.ts
│   ├── playback-controller.test.ts
│   └── storage-backup.test.ts
├── capacitor.config.ts
├── vite.config.ts
├── tsconfig.json
└── package.json
```

---

## 3. Core Data Flow

```text
User Imports PDF (File Picker / Drag & Drop)
  │
  ▼
pdf-engine (SHA-256 fingerprint, pageCount, blob stored in IndexedDB documentBlobs)
  │
  ▼
text-extraction (PDF.js getTextContent per page on demand; detects scanned pages)
  │  └─ Optional local Tesseract.js OCR for image-only pages (persisted per page)
  ▼
document-structuring
  ├─ Line grouping (baseline Y clustering)
  ├─ Multi-column gutter detection (column 1 top→bottom, column 2 top→bottom)
  ├─ Repeating header/footer tagging (cross-page frequency + margin band)
  ├─ Block classification (heading, paragraph, list_item, table, code, equation, footnote)
  ├─ Math-to-speech normalization & structured table rendering
  └─ Sentence & word segmentation with stable blockId, textHash, PDF bounding boxes
  │
  ▼
Cached in IndexedDB (documentPages)
  │
  ▼
playback-controller (State Machine: idle | loading | playing | paused | buffering | seeking | stopped | error)
  ├─► reading-engine (builds chunk queue, resolves seeks, page jumps, selection start)
  ├─► speech-engine (chunks → Kokoro Web Worker WAV OR local System SpeechSynthesis)
  │     └─ emits onWordBoundary / onProgress / onChunkEnd
  ├─► position-tracker (updates exact position, debounces saves to IndexedDB)
  ├─► Viewer (renders visible PDF pages + synchronized paragraph/sentence/word highlight)
  └─► MediaSession API (OS hardware media keys & Android lock-screen controls)

Parallel Loop:
Microphone (getUserMedia with echoCancellation + noiseSuppression)
  │
  ▼
VAD & Audio Capture (tracks energy, detects speech onset during TTS playback = barge-in)
  │
  ▼
AsrEngine (Whisper ONNX Worker [offline] OR opt-in Browser SpeechRecognition)
  │
  ▼
Echo Guard (filters transcripts overlapping recently spoken TTS output)
  │
  ▼
command-interpreter (deterministic intent/slot parser + fuzzy aliases + numbers)
  │
  ▼
playback-controller / bookmarks / position-tracker / UI actions (+ optional brief spoken confirmation)
```

---

## 4. Playback Controller State Machine

```text
idle ──load/play──► loading ──chunk ready──► playing
  ▲                   │                        │ ▲
  │                   ▼                        │ │
  │                 error            pause ◄───┘ └─── resume
  │                                    │
  │                                    ▼
  ◄──────── stop / doc switch ────── paused / seeking / buffering
```

Every asynchronous operation (`loadDocument`, `prepareChunk`, `synthesize`, `seek`) carries an incremented `operationId` and `AbortController`. Stale completions check `signal.aborted` and `opId === currentOpId` before mutating state or queueing audio, eliminating duplicate paragraphs and race conditions.

---

## 5. IndexedDB Schema (Dexie v1)

| Table | Primary Key | Indexes | Purpose |
|---|---|---|---|
| `documents` | `id` | `title, lastOpenedAt, importedAt, fingerprint, collection` | Lightweight document metadata for fast library rendering |
| `documentBlobs` | `documentId` | — | Raw PDF `ArrayBuffer` / `Blob` separated from metadata |
| `documentPages` | `id` (`${documentId}:${pageIndex}`) | `documentId, pageIndex, extractionStatus` | Cached extracted text, structured blocks, OCR confidence |
| `readingPositions` | `documentId` | `updatedAt` | Latest persisted `ReadingPosition` per document |
| `bookmarks` | `id` | `documentId, createdAt` | Manual & voice bookmarks with full position snapshot & note |
| `readingSessions` | `id` | `documentId, startedAt` | Aggregated study sessions (deduplicating brief pauses) |
| `settings` | `key` | — | Key-value user preferences |
| `modelPacks` | `id` | `language, type, status` | Installed/downloaded TTS & ASR model metadata |
| `diagnosticLogs` | `++id` | `level, scope, timestamp` | Bounded local ring-buffer of structured error/info logs |

---

## 6. Cross-Device Strategy

- **Stage 1 (Active):** Local-only IndexedDB per device. Works 100% offline.
- **Stage 2 (Active):** Portable JSON backup export/import (metadata, positions, bookmarks, settings, history; optional extracted text; optional raw PDF inclusion).
- **Stage 3 (Interface Ready):** `SyncAdapter` interface (`pushChanges`, `pullChanges`, `resolveConflict`, `healthCheck`) prepared for a future user-controlled, self-hosted encrypted server or local-network sync daemon. Clearly marked unconfigured in the UI.
