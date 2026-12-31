# Testing Strategy & Acceptance Matrix — EyeGiveUp

## 1. Automated Unit & Integration Tests (Vitest)

Run all automated tests:

```bash
npm test
```

Run with coverage:

```bash
npm run test:coverage
```

| Test File | What It Verifies |
|---|---|
| `tests/command-interpreter.test.ts` | Exact, natural-alias, and fuzzy matching for every playback, navigation, speed, position, bookmark, and reading-option command; spoken number parsing ("page thirty five", "1.5 times", "go back thirty seconds"); non-command rejection. |
| `tests/echo-guard.test.ts` | Suppression of TTS speaker echo overlapping recent spoken buffers while still allowing deliberate barge-in commands ("stop", "pause"). |
| `tests/math-speech.test.ts` | Conversion of exponents, subscripts, Greek letters, fractions, operators, and academic equations (`x² + y² = z²`, `∑`, `∫`, `≤`, `≠`). |
| `tests/document-structuring.test.ts` | Single-column vs. two-column reading order detection, repeating header/footer detection across pages, heading/list/code/equation/table classification, structured table row reading, sentence & word bounding-box preservation. |
| `tests/reading-engine.test.ts` | Chunk iteration, cross-page continuous reading, `goBackSeconds` / `goForwardSeconds` timing navigation, sentence/paragraph/page/section jumps, selection-to-position matching. |
| `tests/position-tracker.test.ts` | Hash computation, exact position save/restore, document modification detection and nearest-paragraph fallback recovery, precision labeling. |
| `tests/playback-controller.test.ts` | State machine transitions (`idle → loading → playing → paused → seeking → stopped`), cancellation of stale async chunks via `AbortController`, no duplicate paragraph replay, clean document switch. |
| `tests/storage-backup.test.ts` | Backup JSON export/import schema validation, round-trip integrity, rejection of malformed/corrupt backup payloads. |

---

## 2. Type Safety & Production Build Verification

```bash
npm run typecheck
npm run build
```

Verify zero TypeScript errors (strict mode) and clean Vite + PWA service-worker generation (`dist/sw.js`, `dist/manifest.webmanifest`).

---

## 3. Manual & Real-Device Acceptance Checklist

### Core PDF Processing
- [ ] Import a standard single-column text PDF via file picker and drag-and-drop.
- [ ] Import a large (200+ page) textbook; confirm lazy rendering keeps UI responsive.
- [ ] Import a two-column research paper; verify left column finishes before right column starts.
- [ ] Confirm repeating page headers/footers are skipped by default and read when toggled on.
- [ ] Confirm equations read naturally ("x squared plus y squared equals z squared").
- [ ] Confirm tables switch cleanly between Normal and Structured reading mode.
- [ ] Import a scanned image-only PDF; verify detection banner and optional local OCR flow with confidence readout.

### Speech Synthesis
- [ ] Read aloud with local OS System voice (zero download).
- [ ] Download Kokoro-82M neural voice pack, preview it, verify offline playback after disconnecting network.
- [ ] Adjust speed across 0.5x – 3.0x using slider, buttons, and voice commands without re-synthesizing the whole document.
- [ ] Verify continuous reading across page breaks without duplicate or skipped paragraphs.
- [ ] Stop speech mid-sentence; verify immediate halt and cancelled future chunks.
- [ ] Delete a downloaded model pack and verify storage update.

### Voice Command Recognition
- [ ] Download Whisper tiny.en model pack and verify offline status.
- [ ] Test all 3 modes: Manual, Continuous (while reading), Push-to-Talk (button + `Ctrl+Shift+Space` / configurable shortcut).
- [ ] Test barge-in: say "Stop" while TTS is actively speaking → stops immediately & saves position.
- [ ] Test echo guard: verify TTS audio through speakers does not spuriously execute commands.
- [ ] Test natural phrasings: "Go back a little", "I didn't catch that", "Read slower", "Set speed to 1.5 times", "Go to page 25", "What was the last word?", "Where did I stop?", "Bookmark this".

### Position Tracking & Persistence
- [ ] Stop mid-paragraph, reload browser, reopen PDF → resumes exact saved position.
- [ ] Switch between two PDFs → each keeps its independent position.
- [ ] Repeat a paragraph / seek backward → updates cleanly without corrupting history.
- [ ] Re-import a modified version of the same PDF → detects hash mismatch and recovers to nearest paragraph with notice.

### Offline & Cross-Platform
- [ ] Disconnect internet after loading app + models; reload PWA → app launches, PDFs open, TTS speaks, voice commands work, progress saves.
- [ ] Install PWA on Windows Chrome and Microsoft Edge.
- [ ] Test on Android Chrome & installed Android PWA (portrait + landscape, touch target size ≥ 44px, `MediaSession` lock-screen controls).
- [ ] Export backup JSON → restore on a fresh browser profile → verify positions, bookmarks, settings, and history restore accurately.
- [ ] Test Capacitor Android build separately before claiming native background/screen-lock microphone support.
