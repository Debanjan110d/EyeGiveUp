# EyeGiveUp

An offline-first, free, open-source, cross-platform **voice-controlled PDF reader** designed for long academic study sessions on **Windows PC** and **Android tablets**.

Import PDF textbooks, lecture notes, or research papers locally, listen with natural-sounding offline speech synthesis, and control playback hands-free with spoken commands—including interrupting playback ("Stop", "Go back a little", "Set speed to 1.5x", "Go to page 35").

---

## Key Features

- **100% Free & Local-First:** No subscriptions, no API keys, no mandatory cloud services, no user accounts. Personal PDFs never leave your device.
- **Layout-Aware PDF Processing:**
  - Single-column and multi-column reading order detection (via PDF.js coordinate clustering).
  - Automatic detection and optional skipping of repeating headers and footers.
  - Math-to-speech normalization (Greek letters, superscripts, subscripts, operators, common equations).
  - Structured table reading mode vs. normal flow reading.
  - Optional local OCR (`tesseract.js`) for scanned or image-only PDF pages with confidence reporting.
  - Lazy page rendering and virtualized/buffered viewing for large 200+ page textbooks.
- **Offline Text-to-Speech (Pluggable Engine):**
  - **Built-in Local System Voices** (`window.speechSynthesis`, zero download, native word-boundary events when supported by OS voice).
  - **Offline Neural TTS (`kokoro-js` — Kokoro-82M ONNX, Apache 2.0)** running in a Web Worker via WebGPU or WebAssembly. Voices download once and cache locally for offline use.
  - Chunk-based generation with bounded pre-fetching, instant `AbortController` cancellation, and 0.5x–3.0x speed control.
- **Offline Voice Command Recognition (Barge-In Ready):**
  - **Offline Whisper Worker** (`@huggingface/transformers`, `whisper-tiny.en` / `whisper-base.en` ONNX, MIT/Apache 2.0) running locally via WebGPU/WASM with echo-cancellation and Voice Activity Detection (VAD).
  - Optional opt-in browser `SpeechRecognition` adapter (transparently flagged when not local-only).
  - Deterministic local intent & slot parser with fuzzy matching, natural aliases, and number extraction—no LLM required.
  - Self-trigger / echo protection compares recognized speech against recently spoken TTS chunks.
  - Three listening modes: Manual Mic, Continuous Listening (while reading), and Push-to-Talk.
- **Accurate Reading-Position Tracking:**
  - Tracks `documentId`, `pageIndex` (0-based internally, 1-based UI), `paragraphIndex`, `sentenceIndex`, `wordIndex`, `characterOffset`, `blockId`, `textHash`, and `playbackTimestamp`.
  - Honestly distinguishes `word-boundary` (OS exact boundary events) vs. `char-proportion` (audio duration estimate) vs. `sentence` fallback.
  - Survives pauses, stops, refreshes, closing the app, switching documents, and device restarts.
  - Uses content hashes to recover gracefully if a re-imported PDF has changed.
- **Study & Cross-Device Features:**
  - Local document library with search, sorting, collections, rename, and safe removal.
  - Bookmarks (manual & voice-created) with notes and reading session history.
  - Click any paragraph or select text to start reading from that exact location.
  - Distraction-free audio-only reading mode.
  - Installable PWA for Windows (Chrome/Edge) and Android (Chrome), plus `MediaSession` lock-screen/hardware media controls.
  - Portable JSON backup export/import (metadata, positions, bookmarks, settings, optional extracted text/PDFs).
  - Typed `SyncAdapter` interface prepared for future self-hosted sync (no fake cloud sync).
  - Capacitor Android wrapper configuration for native foreground service / screen-lock reliability.

---

## Requirements

- Node.js 20+ (developed with Node 24)
- npm 10+
- Modern Chromium browser (Chrome or Microsoft Edge on Windows; Chrome on Android)
- Optional for Android native APK: Android Studio / Android SDK + JDK 17

No `.env` file or API keys are required.

---

## Quick Start

```bash
# Install dependencies
npm install

# Run development server (includes COOP/COEP headers for multi-threaded WASM when needed)
npm run dev

# Run unit & integration tests
npm test

# Type-check & build production PWA
npm run typecheck
npm run build

# Preview production build locally
npm run preview
```

---

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — Module layout, data flow, state machine, engine abstractions, and database schema.
- [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md) — Phase-by-phase build roadmap and completion status.
- [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md) — ADRs, license audit, model sizing, and platform trade-offs.
- [TESTING.md](./TESTING.md) — Automated test suite, manual acceptance matrix, offline & real-device test procedures.
- [docs/ANDROID_BUILD.md](./docs/ANDROID_BUILD.md) — Capacitor Android wrapper, APK build steps, and background audio notes.
- [docs/MODELS.md](./docs/MODELS.md) — Offline TTS and ASR model download, storage, caching, and deletion guide.

---

## Privacy

- Zero telemetry, zero analytics, zero mandatory accounts.
- All PDFs, extracted text, bookmarks, reading positions, and session history live in your device's IndexedDB.
- Microphone audio is processed locally inside your browser worker (unless you explicitly opt into the browser's `SpeechRecognition` engine).
- Check Settings → Offline Readiness to inspect storage usage, cached models, and persistent storage status.

---

## License

Application source code: MIT. Third-party open-source dependencies and downloadable models retain their respective permissive licenses (Apache 2.0, MIT, SIL OFL 1.1)—see [TECHNICAL_DECISIONS.md](./TECHNICAL_DECISIONS.md#license-audit).
