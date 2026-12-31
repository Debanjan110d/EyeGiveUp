import { normalizeForComparison } from '../document-structuring/hash';
import type { ParsedCommand } from '../command-interpreter/commandInterpreter';

interface SpokenSnippet {
  normalized: string;
  tokens: Set<string>;
  timestamp: number;
}

const URGENT_BARGE_IN_INTENTS = new Set(['stop', 'pause']);

/**
 * Prevents the application's own TTS speaker output from triggering false voice commands.
 * Maintains a rolling window of recently spoken TTS text and compares incoming ASR transcripts.
 * Short urgent commands ("stop", "pause") bypass broad overlap checks when standalone so
 * the user can always interrupt playback reliably.
 */
export class EchoGuard {
  private recent: SpokenSnippet[] = [];
  private readonly windowMs: number;

  constructor(windowMs = 6000) {
    this.windowMs = windowMs;
  }

  recordSpokenText(text: string, now = Date.now()): void {
    const normalized = normalizeForComparison(text);
    if (!normalized) return;
    const tokens = new Set(normalized.split(' ').filter((t) => t.length >= 2));
    this.recent.push({ normalized, tokens, timestamp: now });
    this.prune(now);
  }

  clear(): void {
    this.recent = [];
  }

  private prune(now: number): void {
    this.recent = this.recent.filter((s) => now - s.timestamp <= this.windowMs);
  }

  /**
   * Returns true if the recognized transcript is likely acoustic echo from recent TTS playback.
   */
  isLikelyEcho(transcript: string, parsedCommand?: ParsedCommand, now = Date.now()): boolean {
    this.prune(now);
    if (this.recent.length === 0) return false;

    const norm = normalizeForComparison(transcript);
    if (!norm) return true;

    const words = norm.split(' ').filter(Boolean);

    // Standalone single-word urgent barge-in commands ("stop", "pause") should almost never
    // be suppressed unless the TTS literally just spoke only that single word.
    if (
      parsedCommand &&
      URGENT_BARGE_IN_INTENTS.has(parsedCommand.intent) &&
      words.length <= 2
    ) {
      const exactSingleMatch = this.recent.some((s) => s.normalized === norm);
      return exactSingleMatch;
    }

    // Check direct substring echo inside recently spoken text
    for (const snippet of this.recent) {
      if (words.length >= 3 && snippet.normalized.includes(norm)) {
        return true;
      }
      if (words.length >= 2) {
        let overlap = 0;
        for (const w of words) {
          if (w.length >= 2 && snippet.tokens.has(w)) overlap++;
        }
        const significant = words.filter((w) => w.length >= 2).length;
        if (significant >= 2 && overlap / significant >= 0.72) {
          return true;
        }
      }
    }

    return false;
  }
}
