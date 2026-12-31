# Offline Speech & OCR Models Guide

EyeGiveUp never bundles multi-hundred-megabyte neural weights inside the initial app download. Instead, models download on demand when you choose them and cache locally in browser Cache Storage so they work completely offline afterward.

## Available Models

| Pack | Engine | Type | Size | License | Status |
|---|---|---|---|---|---|
| Local System Voices | OS `speechSynthesis` | TTS | 0 MB | OS-provided | Ready (Zero download) |
| Kokoro-82M (q8 ONNX) | `kokoro-js` | TTS | ~86 MB | Apache-2.0 | Ready (English, 7 curated voices) |
| Whisper Tiny English | `@huggingface/transformers` | ASR | ~42 MB | MIT | Ready (Fast local commands) |
| Whisper Base English | `@huggingface/transformers` | ASR | ~78 MB | MIT | Ready (Higher accuracy) |
| Tesseract English | `tesseract.js` | OCR | ~15 MB | Apache-2.0 | Auto-downloads on first OCR |
| Hindi Neural TTS | `sherpa-onnx` (future) | TTS | ~64 MB | To verify | Roadmap (not yet verified) |
| Bengali Neural TTS | `sherpa-onnx` (future) | TTS | ~64 MB | To verify | Roadmap (not yet verified) |

## Managing Storage

Open **Settings → Voices & Models** to:
- Preview voices before switching.
- Download neural TTS or Whisper ASR models with live progress bars.
- Delete downloaded models to reclaim browser storage immediately.

Open **Settings → Offline & Backup** to check persistent storage status and total local quota usage.

## Zero Cloud Fallback Policy

- **TTS:** EyeGiveUp filters `speechSynthesis` to local OS voices by default. Network-backed browser voices are hidden unless you explicitly check *"Show browser network voices too"*.
- **ASR:** Whisper runs inside a dedicated Web Worker (`whisper-asr.worker.ts`) using WebGPU or WebAssembly. Browser `SpeechRecognition` is only available as an explicit opt-in option.
- **No API keys** or subscriptions are ever required.
