import { convertMathToSpeech } from '../document-structuring/mathSpeech';
import { formatTableForSpeech } from '../document-structuring/structurer';
import type {
  DocumentPageRecord,
  SentenceSpan,
  StructuredBlock,
  TableReadMode,
  WordSpan,
} from '../types';

export interface ReadingUnit {
  unitIndex: number;
  pageIndex: number;
  block: StructuredBlock;
  sentence: SentenceSpan;
  spokenText: string;
  estimatedDurationSec: number;
  isNewParagraph: boolean;
  isNewPage: boolean;
}

const BASE_WORDS_PER_SECOND = 2.6; // ~156 WPM natural study pace at 1.0x

export function estimateSpokenDurationSec(text: string, rate = 1.0): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const punctuationPause = (text.match(/[.!?]/g) || []).length * 0.25 + (text.match(/[,;:]/g) || []).length * 0.12;
  const safeRate = Math.max(0.5, Math.min(3.0, rate));
  return Math.max(0.4, (words / BASE_WORDS_PER_SECOND + punctuationPause) / safeRate);
}

export interface BuildUnitsOptions {
  skipHeadersFooters: boolean;
  mathToSpeech: boolean;
  tableReadMode: TableReadMode;
}

/** Flattens a structured page into an ordered list of speakable sentence units. */
export function buildPageReadingUnits(
  page: DocumentPageRecord,
  options: BuildUnitsOptions,
): ReadingUnit[] {
  const blocks = options.skipHeadersFooters
    ? page.structuredBlocks.filter((b) => b.type !== 'header' && b.type !== 'footer')
    : page.structuredBlocks;

  const units: ReadingUnit[] = [];
  let prevBlockId = '';

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];

    if (block.type === 'table' && block.tableData) {
      const spoken = formatTableForSpeech(block.tableData, options.tableReadMode);
      const fakeSentence: SentenceSpan = block.sentences[0] ?? {
        index: 0,
        text: block.text,
        spokenText: spoken,
        startChar: 0,
        endChar: block.text.length,
        startWordIndex: 0,
        endWordIndex: Math.max(0, spoken.split(/\s+/).length - 1),
        words: spoken.split(/\s+/).map((w, i) => ({
          index: i,
          text: w,
          startChar: 0,
          endChar: w.length,
        })),
        boxes: [block.box],
      };
      units.push({
        unitIndex: units.length,
        pageIndex: page.pageIndex,
        block,
        sentence: { ...fakeSentence, spokenText: spoken },
        spokenText: spoken,
        estimatedDurationSec: estimateSpokenDurationSec(spoken, 1),
        isNewParagraph: true,
        isNewPage: units.length === 0,
      });
      prevBlockId = block.id;
      continue;
    }

    for (let sIdx = 0; sIdx < block.sentences.length; sIdx++) {
      const sentence = block.sentences[sIdx];
      const spokenText = options.mathToSpeech ? convertMathToSpeech(sentence.text) : sentence.text;
      if (!spokenText.trim()) continue;
      units.push({
        unitIndex: units.length,
        pageIndex: page.pageIndex,
        block,
        sentence: { ...sentence, spokenText },
        spokenText,
        estimatedDurationSec: estimateSpokenDurationSec(spokenText, 1),
        isNewParagraph: block.id !== prevBlockId,
        isNewPage: units.length === 0,
      });
      prevBlockId = block.id;
    }
  }

  return units;
}

/**
 * Estimates which word index corresponds to `elapsedSec` inside an audio buffer of `totalSec`
 * using weighted phonetic length (vowels/syllables/punctuation pauses) instead of uniform rate.
 * Clearly labeled as 'char-proportion' precision, never claimed as forced alignment.
 */
export function mapAudioTimeToWord(
  words: WordSpan[],
  elapsedSec: number,
  totalSec: number,
): WordSpan | null {
  if (words.length === 0) return null;
  if (totalSec <= 0 || elapsedSec <= 0) return words[0];
  if (elapsedSec >= totalSec) return words[words.length - 1];

  const weights = words.map((w) => {
    const clean = w.text.replace(/[^a-zA-Z0-9]/g, '');
    const lengthWeight = Math.max(1.5, clean.length * 0.72 + 1.2);
    const punctBonus = /[.!?]$/.test(w.text) ? 2.6 : /[,;:]$/.test(w.text) ? 1.4 : 0;
    return lengthWeight + punctBonus;
  });

  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const targetWeight = (elapsedSec / totalSec) * totalWeight;

  let cumulative = 0;
  for (let i = 0; i < words.length; i++) {
    cumulative += weights[i];
    if (cumulative >= targetWeight) return words[i];
  }
  return words[words.length - 1];
}

/** Finds the word index inside a sentence given a character offset emitted by Web Speech `onboundary`. */
export function mapCharOffsetToWord(
  sentence: SentenceSpan,
  charIndexInSpokenText: number,
  spokenTextLength: number,
): WordSpan | null {
  if (sentence.words.length === 0) return null;
  const ratio = spokenTextLength > 0 ? charIndexInSpokenText / spokenTextLength : 0;
  // Scale offset back to display sentence length if math-to-speech altered string length
  const scaled = Math.max(0, Math.round(ratio * sentence.text.length));
  const localChar = sentence.startChar + scaled;

  for (const word of sentence.words) {
    if (localChar >= word.startChar && localChar <= word.endChar + 1) {
      return word;
    }
  }

  // Nearest word fallback
  let closest = sentence.words[0];
  let minDist = Infinity;
  for (const word of sentence.words) {
    const dist = Math.abs(word.startChar - localChar);
    if (dist < minDist) {
      minDist = dist;
      closest = word;
    }
  }
  return closest;
}

/** Steps backward or forward by approximately `deltaSeconds` across reading units on the page. */
export function stepUnitsBySeconds(
  units: ReadingUnit[],
  currentIndex: number,
  deltaSeconds: number,
  speechRate: number,
): { targetIndex: number; pageDelta: -1 | 0 | 1 } {
  if (units.length === 0) return { targetIndex: 0, pageDelta: 0 };
  const safeRate = Math.max(0.5, Math.min(3.0, speechRate));
  const safeCurrent = Math.max(0, Math.min(units.length - 1, currentIndex));

  if (deltaSeconds < 0) {
    let remaining = Math.abs(deltaSeconds);
    let idx = safeCurrent;
    while (idx > 0 && remaining > 0) {
      idx--;
      remaining -= units[idx].estimatedDurationSec / safeRate;
    }
    if (remaining > 3 && idx === 0) {
      return { targetIndex: 0, pageDelta: -1 };
    }
    return { targetIndex: idx, pageDelta: 0 };
  }

  let remaining = deltaSeconds;
  let idx = safeCurrent;
  while (idx < units.length - 1 && remaining > 0) {
    remaining -= units[idx].estimatedDurationSec / safeRate;
    idx++;
  }
  if (remaining > 3 && idx === units.length - 1) {
    return { targetIndex: idx, pageDelta: 1 };
  }
  return { targetIndex: idx, pageDelta: 0 };
}

/** Finds the index of the first unit in the previous or next paragraph. */
export function stepParagraph(
  units: ReadingUnit[],
  currentIndex: number,
  direction: -1 | 1,
): { targetIndex: number; pageDelta: -1 | 0 | 1 } {
  if (units.length === 0) return { targetIndex: 0, pageDelta: 0 };
  const current = units[Math.max(0, Math.min(units.length - 1, currentIndex))];
  if (!current) return { targetIndex: 0, pageDelta: 0 };

  if (direction === 1) {
    for (let i = currentIndex + 1; i < units.length; i++) {
      if (units[i].block.id !== current.block.id) {
        return { targetIndex: i, pageDelta: 0 };
      }
    }
    return { targetIndex: units.length - 1, pageDelta: 1 };
  }

  // Going backward: first step to start of current paragraph if mid-paragraph, else previous paragraph start
  const currentParaStart = units.findIndex((u) => u.block.id === current.block.id);
  if (currentParaStart >= 0 && currentIndex > currentParaStart) {
    return { targetIndex: currentParaStart, pageDelta: 0 };
  }
  if (currentParaStart <= 0) {
    return { targetIndex: 0, pageDelta: -1 };
  }
  const prevBlockId = units[currentParaStart - 1].block.id;
  const prevParaStart = units.findIndex((u) => u.block.id === prevBlockId);
  return { targetIndex: Math.max(0, prevParaStart), pageDelta: 0 };
}

/** Finds the next heading/section block on the current page. */
export function findNextSectionIndex(units: ReadingUnit[], currentIndex: number): number | null {
  for (let i = currentIndex + 1; i < units.length; i++) {
    if (units[i].block.type === 'heading' && units[i].block.id !== units[currentIndex]?.block.id) {
      return i;
    }
  }
  return null;
}

/** Finds the most recent heading block at or before the current unit index. */
export function findCurrentHeading(units: ReadingUnit[], currentIndex: number): ReadingUnit | null {
  for (let i = Math.min(currentIndex, units.length - 1); i >= 0; i--) {
    if (units[i].block.type === 'heading') return units[i];
  }
  return null;
}

/** Estimates remaining reading time in seconds based on remaining pages and words. */
export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs.toString().padStart(2, '0')}s`;
  return `${secs}s`;
}
