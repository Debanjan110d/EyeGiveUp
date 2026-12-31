# Development Plan — EyeGiveUp

This plan tracks incremental implementation from repository initialization through verification and release packaging.

## Phase 0: Repository Inspection & Planning
- [x] Inspect host environment (Node 24, npm 11, Git 2.55, JDK 17; confirmed no existing project repo on `D:\projects\EyeGiveUp`).
- [x] Evaluate open-source offline TTS/ASR engines & licenses (`kokoro-js`, `@huggingface/transformers` Whisper, `pdfjs-dist`, `dexie`, `tesseract.js`).
- [x] Create `README.md`, `ARCHITECTURE.md`, `DEVELOPMENT_PLAN.md`, `TECHNICAL_DECISIONS.md`, `TESTING.md`.

## Phase 1: Application Foundation
- [x] Scaffold Vite + React + TypeScript strict mode + Tailwind CSS v4 project.
- [x] Bundle offline typography (`IBM Plex Sans`, `IBM Plex Mono`) via `@fontsource`.
- [x] Configure design tokens (modern brutalist minimal, lime accent, dark & light modes, accessible contrast, 4px spacing grid).
- [x] Configure PWA manifest, icons (180/192/512 PNG + SVG), and `vite-plugin-pwa` service worker for offline shell caching.
- [x] Implement Dexie.js IndexedDB schema, storage persistence request, quota display, and local diagnostic logger.
- [x] Implement Zustand store & settings persistence.

## Phase 2: PDF Functionality
- [x] Implement `pdf-engine` with local bundled PDF.js worker, SHA-256 fingerprinting, lazy page rendering, and document disposal.
- [x] Implement `text-extraction` with coordinate preservation and scanned-page detection.
- [x] Implement `document-structuring`: line clustering, multi-column gutter detection, repeating header/footer detection, block classification, math-to-speech normalization, structured table formatting, sentence & word segmentation with bounding boxes.
- [x] Implement optional local `tesseract.js` OCR (lazy-loaded) with per-page confidence tracking.
- [x] Implement local document library (import picker, drag & drop, rename, search, sort, collections, delete confirmation).

## Phase 3: Speech Synthesis
- [x] Define `TtsEngine` abstraction and `VoiceInfo` catalog.
- [x] Implement `SystemTtsEngine` (local OS voices via `window.speechSynthesis`, `onboundary` word tracking, honest local/cloud badge).
- [x] Implement `KokoroTtsEngine` (off-thread `kokoro-tts.worker.ts`, quantized ONNX model download/cache, WebGPU with WASM fallback, playback-rate control preserving pitch, chunk synthesis).
- [x] Build Voice & Model Manager UI (download, progress bar, preview, delete, storage usage, Hindi/Bengali pack readiness roadmap).
- [x] Implement `playback-controller` state machine with `AbortController`, chunk queue, bounded prefetch buffer, speed 0.5x–3.0x, pause/resume/stop, and continuous multi-page playback.

## Phase 4: Voice Command Recognition
- [x] Define `AsrEngine` abstraction.
- [x] Implement audio capture + Energy VAD with echo cancellation, noise suppression, auto gain control, and barge-in detection during TTS playback.
- [x] Implement `WhisperAsrEngine` (off-thread `whisper-asr.worker.ts`, `onnx-community/whisper-tiny.en` / `base.en` cached locally).
- [x] Implement opt-in `BrowserAsrEngine` with transparent privacy notice.
- [x] Implement `echo-guard` to prevent TTS speaker output from triggering false commands.
- [x] Implement `command-interpreter` (all playback, navigation, speed, position/bookmark, and reading-option commands, natural aliases, fuzzy matching, number parsing, spoken confirmations/clarifications).
- [x] Implement 3 listening modes (Manual, Continuous while reading, Push-to-Talk) + Windows keyboard shortcut + visible mic indicator.

## Phase 5: Position Tracking & Synchronized Highlighting
- [x] Implement `position-tracker` with exact `ReadingPosition` structure, honest precision tracking (`word-boundary` | `char-proportion` | `sentence`), debounced auto-save, flush on pause/stop/unload/switch.
- [x] Implement content-hash verification & recovery on document reopen/re-import.
- [x] Build PDF Viewer synchronized highlight overlay (paragraph / sentence / word toggles, highlight color choices, auto-scroll, auto page flip).
- [x] Support starting from page number, clicking any paragraph, selecting text, voice command, or saved resume position.

## Phase 6: Study Features
- [x] Implement bookmarks CRUD (manual + voice commands + jump + notes).
- [x] Implement reading history & session deduplication + estimated remaining listening time.
- [x] Implement Distraction-Free audio-only reading mode.
- [x] Implement keyboard shortcuts legend & screen-reader live-region announcements.

## Phase 7: Android, Backup & Sync Adapter
- [x] Responsive tablet layout (portrait & landscape, large touch targets, portrait drawer / split view).
- [x] `MediaSession` API integration for hardware keys and lock-screen media controls.
- [x] Portable JSON backup export & restore (Stage 2).
- [x] Typed `SyncAdapter` interface & self-hosted stub (Stage 3, honestly marked unconfigured).
- [x] Capacitor configuration (`capacitor.config.ts`) & `docs/ANDROID_BUILD.md`.

## Phase 8: Verification, Hardening & Release
- [x] Write & run Vitest unit/integration tests (6 files, 22 tests passing).
- [x] Run TypeScript strict check (`tsc --noEmit` — 0 errors).
- [x] Verify production Vite + PWA service worker build (`dist/sw.js`, `dist/manifest.webmanifest`, 104 precached entries).
- [x] Create GitHub repository `EyeGiveUp` and push code.
- [x] Deploy production app to Vercel (`eyegiveup`).
- [x] Document live deployment URL, verification notes, and known limitations.
