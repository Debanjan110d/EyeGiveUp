# Technical Decisions & License Audit — EyeGiveUp

## ADR-001: Shared React + TypeScript + Vite PWA (with Optional Capacitor Wrapper)
- **Decision:** Build one shared React 19 + TypeScript (strict) + Vite + Tailwind CSS v4 codebase deployed as an installable PWA for Windows (Chrome/Edge) and Android (Chrome), plus Capacitor configuration for native Android wrapping when background microphone/screen-lock foreground services are needed.
- **Rationale:** Satisfies cross-platform requirements without maintaining two separate codebases. Windows Chrome/Edge PWAs install cleanly and run completely offline via Workbox service workers. Browser background audio/mic restrictions on Android are explicitly documented rather than misrepresented.

## ADR-002: Dual Offline TTS Architecture (`SystemTtsEngine` + `KokoroTtsEngine`)
- **Decision:** Ship two genuine offline TTS engines behind a shared `TtsEngine` interface:
  1. `SystemTtsEngine` (`window.speechSynthesis`, zero download): Instant startup, native Windows/Android local voices, emits real `onboundary` word events on supported OS voices. Explicitly surfaces `localService` status so users know whether a voice is offline.
  2. `KokoroTtsEngine` (`kokoro-js`, Kokoro-82M ONNX, Apache 2.0): High-naturalness neural TTS running off the main thread in a Web Worker using WebGPU (with WASM fallback). Model weights (~80 MB q8) download once on user action and cache permanently in browser Cache Storage.
- **Alternative Considered:** `sherpa-onnx` WASM directly. While strong on native C++/Android, its browser WASM packaging requires manual multi-file `.wasm`/`.data`/COOP-COEP orchestration across bundlers and has fewer turnkey npm packages than `kokoro-js` and `@huggingface/transformers`. We preserve the `TtsEngine` interface so a Capacitor native `sherpa-onnx` plugin can plug in directly for Android (including future Hindi/Bengali VITS packs).

## ADR-003: Offline Voice Command Recognition (`WhisperAsrEngine` + VAD + Local Parser)
- **Decision:** Use `@huggingface/transformers` running quantized `onnx-community/whisper-tiny.en` (or `base.en`) in a dedicated Web Worker (`whisper-asr.worker.ts`) fed by a Web Audio API VAD with `echoCancellation: true`, `noiseSuppression: true`, and `autoGainControl: true`. Pair it with a deterministic local intent/slot parser + fuzzy matching + echo guard.
- **Rationale:** Zero cloud dependency, zero API keys, runs offline after a single ~40 MB download, handles continuous barge-in listening while TTS plays, and understands natural aliases without needing a heavy LLM.
- **Browser Fallback Policy:** `window.SpeechRecognition` is offered only as an explicit **opt-in** adapter labeled with its online/offline privacy status—never silently activated as an "offline" engine.

## ADR-004: Honest Word-Level Position Tracking
- **Decision:** Track `precision: 'word-boundary' | 'char-proportion' | 'sentence'` explicitly on every reading state update and UI badge.
  - Exact `onboundary` events from local OS voices → `word-boundary`.
  - Neural audio chunks (`kokoro-js`) with known duration → proportional phonetic/character timing mapped against actual `AudioElement.currentTime` (labeled **Estimated word sync**, NOT falsely claimed as forced alignment).
  - Fallback when neither is available → `sentence`.
- **Rationale:** Complies strictly with engineering honesty while delivering smooth, practical highlighting and reliable mid-paragraph resume.

## ADR-005: Separate PDF Blob Storage in IndexedDB
- **Decision:** Store raw PDF `Blob`/`ArrayBuffer` records in a dedicated `documentBlobs` table, separate from `documents` metadata and `documentPages` extracted structures.
- **Rationale:** Keeps document library listing, search, and sorting instantaneous even with dozens of 50+ MB textbooks stored locally.

## ADR-006: Design System & Offline Typography
- **Decision:** Bold, industrial, editorial brutalism with sharp angular geometry (`0px` radii), asymmetrical layouts, strong rectangular color blocks, and the official 5-color **EyeGiveUp** palette:
  - Energy Red: `#FF3D0A` (primary brand color, CTAs, active playback, progress indicators, highlights)
  - Deep Plum Black: `#150B1B` (default app & logo background)
  - Steel Blue: `#1B2B4B` (secondary panels & supporting UI)
  - Slate Gray: `#A8ADB7` (muted text, separators, metadata)
  - Pure White: `#FFFFFF` (primary typography, wordmark, clean document surfaces)
- **Fonts:** `Space Grotesk` (headings), `DM Sans` (body), and `JetBrains Mono` (technical metadata), bundled locally via `@fontsource` so no CDN font call is ever needed offline.
- **Logo:** Geometric eye/open-book hybrid in Energy Red `#FF3D0A` with a subtle audio waveform on Deep Plum Black `#150B1B`, paired with a Pure White `#FFFFFF` wordmark.

## ADR-007: Lazy OCR with Tesseract.js
- **Decision:** Dynamically import `tesseract.js` only when the user requests OCR on detected scanned/low-text pages. Store extracted text + word confidence per page in `documentPages`. Warn clearly when mean confidence < 70%.
- **Rationale:** Prevents bloating the initial PWA bundle while genuinely supporting scanned academic PDFs offline once cached.

## License Audit

| Package / Asset | License | Commercial/Free | Notes |
|---|---|---|---|
| `react`, `react-dom` | MIT | Free | Core UI |
| `typescript`, `vite`, `vitest` | Apache 2.0 / MIT | Free | Build & test |
| `tailwindcss` | MIT | Free | Styling |
| `pdfjs-dist` | Apache 2.0 | Free | PDF rendering & extraction |
| `dexie` | Apache 2.0 | Free | IndexedDB wrapper |
| `zustand` | MIT | Free | Lightweight state |
| `lucide-react` | ISC | Free | Consistent icons |
| `vite-plugin-pwa` | MIT | Free | Workbox service worker |
| `kokoro-js` & Kokoro-82M weights | Apache 2.0 | Free | Local neural TTS |
| `@huggingface/transformers` | Apache 2.0 | Free | Local ONNX runtime |
| Whisper `tiny.en` / `base.en` weights | MIT | Free | Local ASR |
| `tesseract.js` | Apache 2.0 | Free | Optional local OCR |
| `@fontsource/ibm-plex-sans`, `-mono` | SIL OFL 1.1 | Free | Local offline fonts |
| `@capacitor/core` (config) | MIT | Free | Optional Android wrapper |

## Platform Compatibility & Known Risks

1. **Android Background Voice Recognition:** Browsers suspend microphone streams when the screen locks or tab is backgrounded. For true screen-lock playback and mic capture on Android, a Capacitor native wrapper with an Android Foreground Service (`mediaPlayback` / `microphone`) is required (documented in `docs/ANDROID_BUILD.md`).
2. **Multi-Threaded WASM (`SharedArrayBuffer`):** Requires `COOP: same-origin` and `COEP: require-corp` headers. Configured in `vite.config.ts` dev/preview servers; production hosts must send matching headers (single-threaded WASM fallback still works without them, slightly slower).
3. **Echo / Speaker Barge-In Without Headphones:** Hardware echo cancellation helps significantly, and our `echo-guard` suppresses transcripts matching recent TTS output. Headphones give the most reliable barge-in accuracy.
4. **Disk Space for Neural Models:** Kokoro q8 (~80 MB) + Whisper tiny.en (~40 MB) + optional Tesseract eng traineddata (~15 MB) require ~135 MB browser storage quota. `navigator.storage.persist()` is requested automatically.
5. **Hindi / Bengali Voices:** The voice library catalog supports multi-language packs structurally. Do not mark Hindi or Bengali neural voices as ready until a specific open-license model pack is tested end-to-end on Windows and Android.
