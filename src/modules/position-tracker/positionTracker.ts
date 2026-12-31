import { db, type EyeGiveUpDatabase } from '../offline-storage/db';
import { hashText, normalizeForComparison } from '../document-structuring/hash';
import type {
  DocumentPageRecord,
  ReadingPosition,
  StructuredBlock,
  TrackingPrecision,
} from '../types';

export interface PositionTarget {
  pageIndex: number;
  block: StructuredBlock;
  sentenceIndex: number;
  wordIndex: number;
  characterOffset: number;
  precision: TrackingPrecision;
  playbackTimestamp?: number;
  lastWord?: string;
}

export interface ResolvedPosition {
  pageIndex: number;
  block: StructuredBlock;
  sentenceIndex: number;
  wordIndex: number;
  recovered: boolean;
  recoveryReason?: string;
}

/** Builds a ReadingPosition snapshot from a concrete target inside a structured block. */
export function buildReadingPosition(
  documentId: string,
  target: PositionTarget,
): ReadingPosition {
  const sentence = target.block.sentences[target.sentenceIndex] ?? target.block.sentences[0];
  const wordObj = sentence?.words.find((w) => w.index === target.wordIndex) ?? sentence?.words[0];
  return {
    documentId,
    pageIndex: target.pageIndex,
    paragraphIndex: Math.max(0, target.block.paragraphIndex),
    sentenceIndex: Math.max(0, target.sentenceIndex),
    wordIndex: Math.max(0, target.wordIndex),
    characterOffset: Math.max(0, target.characterOffset),
    blockId: target.block.id,
    textHash: target.block.textHash || hashText(target.block.text),
    playbackTimestamp: target.playbackTimestamp,
    precision: target.precision,
    lastWord: target.lastWord ?? wordObj?.text,
    updatedAt: Date.now(),
  };
}

/**
 * Resolves a saved ReadingPosition against an extracted page's structured blocks.
 * If the document changed (blockId or textHash mismatch), recovers to the best matching
 * paragraph on the page and sets `recovered: true` with an honest explanation.
 */
export function resolvePositionOnPage(
  saved: ReadingPosition,
  page: DocumentPageRecord,
  skipHeadersFooters = true,
): ResolvedPosition | null {
  const candidates = skipHeadersFooters
    ? page.structuredBlocks.filter((b) => b.type !== 'header' && b.type !== 'footer')
    : page.structuredBlocks;

  if (candidates.length === 0) return null;

  // 1. Exact blockId + matching hash (ideal case)
  const byId = candidates.find((b) => b.id === saved.blockId);
  if (byId && (!saved.textHash || byId.textHash === saved.textHash)) {
    const safeSentence = clamp(saved.sentenceIndex, 0, Math.max(0, byId.sentences.length - 1));
    const maxWord = byId.sentences[safeSentence]?.endWordIndex ?? 0;
    const minWord = byId.sentences[safeSentence]?.startWordIndex ?? 0;
    const safeWord = clamp(saved.wordIndex, minWord, maxWord);
    return {
      pageIndex: page.pageIndex,
      block: byId,
      sentenceIndex: safeSentence,
      wordIndex: safeWord,
      recovered: false,
    };
  }

  // 2. Same textHash elsewhere on the page (e.g. layout re-extraction shifted IDs)
  if (saved.textHash) {
    const byHash = candidates.find((b) => b.textHash === saved.textHash);
    if (byHash) {
      const safeSentence = clamp(saved.sentenceIndex, 0, Math.max(0, byHash.sentences.length - 1));
      const minWord = byHash.sentences[safeSentence]?.startWordIndex ?? 0;
      const maxWord = byHash.sentences[safeSentence]?.endWordIndex ?? 0;
      return {
        pageIndex: page.pageIndex,
        block: byHash,
        sentenceIndex: safeSentence,
        wordIndex: clamp(saved.wordIndex, minWord, maxWord),
        recovered: true,
        recoveryReason: 'Block layout changed slightly; matched the exact paragraph using its content hash.',
      };
    }
  }

  // 3. Fallback by paragraph index (if document edited in place)
  const byPara = candidates.find((b) => b.paragraphIndex === saved.paragraphIndex);
  if (byPara) {
    const safeSentence = clamp(saved.sentenceIndex, 0, Math.max(0, byPara.sentences.length - 1));
    return {
      pageIndex: page.pageIndex,
      block: byPara,
      sentenceIndex: safeSentence,
      wordIndex: byPara.sentences[safeSentence]?.startWordIndex ?? 0,
      recovered: true,
      recoveryReason: 'Document text changed; resumed from the nearest matching paragraph.',
    };
  }

  // 4. Last resort: start of page
  const first = candidates[0];
  return {
    pageIndex: page.pageIndex,
    block: first,
    sentenceIndex: 0,
    wordIndex: first.sentences[0]?.startWordIndex ?? 0,
    recovered: true,
    recoveryReason: 'Saved position could not be matched exactly; restored to the start of the saved page.',
  };
}

/** Searches blocks across a page for the best match to a user's selected text snippet. */
export function findPositionBySelection(
  page: DocumentPageRecord,
  selectedText: string,
  skipHeadersFooters = true,
): ResolvedPosition | null {
  const query = normalizeForComparison(selectedText);
  if (!query) return null;

  const candidates = skipHeadersFooters
    ? page.structuredBlocks.filter((b) => b.type !== 'header' && b.type !== 'footer')
    : page.structuredBlocks;

  // Direct substring match at sentence level first
  for (const block of candidates) {
    for (const sentence of block.sentences) {
      const normSent = normalizeForComparison(sentence.text);
      if (normSent.includes(query.slice(0, Math.min(48, query.length)))) {
        return {
          pageIndex: page.pageIndex,
          block,
          sentenceIndex: sentence.index,
          wordIndex: sentence.startWordIndex,
          recovered: false,
        };
      }
    }
  }

  // Token overlap fallback for PDF selections with minor ligature/spacing differences
  const queryTokens = new Set(query.split(' ').filter((t) => t.length >= 2));
  let bestScore = 0;
  let bestMatch: ResolvedPosition | null = null;

  for (const block of candidates) {
    for (const sentence of block.sentences) {
      const tokens = normalizeForComparison(sentence.text).split(' ').filter((t) => t.length >= 2);
      if (tokens.length === 0) continue;
      let hits = 0;
      for (const tok of tokens) {
        if (queryTokens.has(tok)) hits++;
      }
      const score = hits / Math.max(1, Math.min(queryTokens.size, tokens.length));
      if (score > bestScore && score >= 0.45) {
        bestScore = score;
        bestMatch = {
          pageIndex: page.pageIndex,
          block,
          sentenceIndex: sentence.index,
          wordIndex: sentence.startWordIndex,
          recovered: false,
        };
      }
    }
  }

  return bestMatch;
}

/**
 * Debounced persistent position writer so rapid word-boundary events do not thrash IndexedDB,
 * while critical events (pause, stop, seek, pagehide, document switch) flush immediately.
 */
export class PositionPersister {
  private pending: ReadingPosition | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly database: EyeGiveUpDatabase;
  private readonly debounceMs: number;

  constructor(database: EyeGiveUpDatabase = db, debounceMs = 1200) {
    this.database = database;
    this.debounceMs = debounceMs;
  }

  schedule(position: ReadingPosition, progressRatio?: number): void {
    this.pending = position;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush(progressRatio);
    }, this.debounceMs);
  }

  async flush(progressRatio?: number): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const pos = this.pending;
    this.pending = null;
    if (!pos) return;
    await persistPositionNow(pos, progressRatio, this.database);
  }

  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

export async function persistPositionNow(
  position: ReadingPosition,
  progressRatio?: number,
  database: EyeGiveUpDatabase = db,
): Promise<void> {
  await database.readingPositions.put(position);
  const update: { lastPageIndex: number; lastOpenedAt: number; progressRatio?: number } = {
    lastPageIndex: position.pageIndex,
    lastOpenedAt: Date.now(),
  };
  if (typeof progressRatio === 'number' && Number.isFinite(progressRatio)) {
    update.progressRatio = Math.max(0, Math.min(1, progressRatio));
  }
  await database.documents.update(position.documentId, update);
}

export async function loadSavedPosition(
  documentId: string,
  database: EyeGiveUpDatabase = db,
): Promise<ReadingPosition | undefined> {
  return database.readingPositions.get(documentId);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
