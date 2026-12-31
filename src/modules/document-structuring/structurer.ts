import type {
  BlockType,
  BoundingBox,
  SentenceSpan,
  StructuredBlock,
  TableData,
  TableReadMode,
  WordSpan,
} from '../types';
import { hashText } from './hash';
import { convertMathToSpeech, looksLikeEquation } from './mathSpeech';

export interface RawTextItem {
  str: string;
  /** X position in PDF viewport space (origin top-left, pixels or points) */
  x: number;
  /** Y position in PDF viewport space (top edge, origin top-left) */
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontName: string;
  hasEOL?: boolean;
}

export interface RawLine {
  y: number;
  height: number;
  xStart: number;
  xEnd: number;
  text: string;
  fontSize: number;
  isBold: boolean;
  isMonospace: boolean;
  items: RawTextItem[];
  column: number;
}

export interface StructuringOptions {
  pageIndex: number;
  pageWidth: number;
  pageHeight: number;
  mathToSpeech?: boolean;
  tableReadMode?: TableReadMode;
  ocrConfidence?: number;
}

export interface StructuredPageResult {
  columnCount: number;
  extractedText: string;
  blocks: StructuredBlock[];
}

const ABBREVIATIONS = new Set([
  'dr',
  'mr',
  'mrs',
  'ms',
  'prof',
  'st',
  'vs',
  'etc',
  'e.g',
  'i.e',
  'fig',
  'figs',
  'eq',
  'eqs',
  'sec',
  'ch',
  'vol',
  'no',
  'pp',
  'al',
  'jr',
  'sr',
  'inc',
  'ltd',
  'dept',
  'univ',
  'ref',
  'approx',
  'cf',
]);

/** Groups positioned PDF text items into logical horizontal line segments, splitting wide column gutters. */
export function groupItemsIntoLines(items: RawTextItem[], pageWidth: number): RawLine[] {
  const valid = items.filter((it) => it.str && it.str.length > 0 && it.str !== '\u0000');
  if (valid.length === 0) return [];

  const sorted = [...valid].sort((a, b) => {
    const yDiff = a.y - b.y;
    if (Math.abs(yDiff) > Math.max(2, Math.min(a.height, b.height) * 0.45)) return yDiff;
    return a.x - b.x;
  });

  const baselineGroups: RawTextItem[][] = [];
  for (const item of sorted) {
    const lastGroup = baselineGroups[baselineGroups.length - 1];
    if (!lastGroup) {
      baselineGroups.push([item]);
      continue;
    }
    const ref = lastGroup[0];
    const tol = Math.max(3, Math.min(ref.height || 10, item.height || 10) * 0.55);
    if (Math.abs(item.y - ref.y) <= tol) {
      lastGroup.push(item);
    } else {
      baselineGroups.push([item]);
    }
  }

  // Split across wide horizontal cell/column gutters (> 4% of page width or > 20pt)
  const gutterThreshold = Math.max(20, pageWidth * 0.038);
  const lines: RawLine[] = [];

  for (const group of baselineGroups) {
    group.sort((a, b) => a.x - b.x);
    const segments: RawTextItem[][] = [[group[0]]];

    for (let i = 1; i < group.length; i++) {
      const prev = group[i - 1];
      const curr = group[i];
      const gap = curr.x - (prev.x + prev.width);
      if (gap > gutterThreshold) {
        segments.push([curr]);
      } else {
        segments[segments.length - 1].push(curr);
      }
    }

    for (const seg of segments) {
      const text = joinSegmentItems(seg).trim();
      if (!text) continue;

      const xStart = Math.min(...seg.map((s) => s.x));
      const xEnd = Math.max(...seg.map((s) => s.x + s.width));
      const y = Math.min(...seg.map((s) => s.y));
      const height = Math.max(...seg.map((s) => s.height || s.fontSize || 10));
      const fontSize =
        seg.reduce((sum, s) => sum + (s.fontSize || s.height || 10) * s.str.length, 0) /
        Math.max(1, seg.reduce((sum, s) => sum + s.str.length, 0));

      const boldChars = seg
        .filter((s) => /bold|black|heavy|semibold|demi/i.test(s.fontName))
        .reduce((sum, s) => sum + s.str.length, 0);
      const totalChars = Math.max(1, seg.reduce((sum, s) => sum + s.str.length, 0));
      const monoChars = seg
        .filter((s) => /mono|courier|consolas|menlo|code|fira/i.test(s.fontName))
        .reduce((sum, s) => sum + s.str.length, 0);

      lines.push({
        y,
        height,
        xStart,
        xEnd,
        text,
        fontSize,
        isBold: boldChars / totalChars > 0.5,
        isMonospace: monoChars / totalChars > 0.6,
        items: seg,
        column: 0,
      });
    }
  }

  return lines;
}

function joinSegmentItems(seg: RawTextItem[]): string {
  let out = '';
  for (let i = 0; i < seg.length; i++) {
    const curr = seg[i];
    if (i > 0) {
      const prev = seg[i - 1];
      const gap = curr.x - (prev.x + prev.width);
      const spaceWidth = Math.max(1.5, (prev.fontSize || 10) * 0.22);
      if (gap > spaceWidth && !out.endsWith(' ') && !curr.str.startsWith(' ')) {
        out += ' ';
      }
    }
    out += curr.str;
  }
  return out.replace(/\s+/g, ' ');
}

/** Groups raw line segments sharing nearly identical Y baselines into visual rows. */
function clusterLinesByY(lines: RawLine[]): RawLine[][] {
  const sorted = [...lines].sort((a, b) => a.y - b.y || a.xStart - b.xStart);
  const rows: RawLine[][] = [];
  for (const line of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(line.y - last[0].y) <= Math.max(4, Math.min(line.height, last[0].height) * 0.65)) {
      last.push(line);
    } else {
      rows.push([line]);
    }
  }
  for (const row of rows) row.sort((a, b) => a.xStart - b.xStart);
  return rows;
}

/**
 * Detects whether a page uses 1-column or 2-column prose layout.
 * Specifically avoids misclassifying 3+ column tables as 2-column prose!
 */
export function assignColumns(lines: RawLine[], pageWidth: number): number {
  if (lines.length < 6 || pageWidth <= 0) return 1;

  // If many visual rows contain 3+ distinct horizontal segments, it is likely a table, not 2-col prose
  const yRows = clusterLinesByY(lines);
  const threePlusCellRows = yRows.filter((r) => r.length >= 3).length;
  if (threePlusCellRows >= 2) {
    for (const line of lines) line.column = 0;
    return 1;
  }

  const mid = pageWidth * 0.5;
  const leftBandEnd = pageWidth * 0.48;
  const rightBandStart = pageWidth * 0.52;

  const leftOnly = lines.filter((l) => l.xEnd <= pageWidth * 0.51 && l.text.length >= 12);
  const rightOnly = lines.filter((l) => l.xStart >= pageWidth * 0.49 && l.text.length >= 12);
  const spanning = lines.filter(
    (l) => l.xStart < leftBandEnd && l.xEnd > rightBandStart && l.xEnd - l.xStart > pageWidth * 0.55,
  );

  const hasTwoColumns =
    leftOnly.length >= 3 &&
    rightOnly.length >= 3 &&
    spanning.length < (leftOnly.length + rightOnly.length) * 0.45;

  if (!hasTwoColumns) {
    for (const line of lines) line.column = 0;
    return 1;
  }

  const firstColLineY = Math.min(...leftOnly.map((l) => l.y), ...rightOnly.map((l) => l.y));
  for (const line of lines) {
    const width = line.xEnd - line.xStart;
    if (width > pageWidth * 0.58 && line.xStart < pageWidth * 0.35 && line.xEnd > pageWidth * 0.65) {
      line.column = line.y < firstColLineY ? -1 : 3;
    } else if ((line.xStart + line.xEnd) / 2 < mid) {
      line.column = 0;
    } else {
      line.column = 1;
    }
  }

  return 2;
}

/** Splits paragraph text into sentences while respecting abbreviations and decimals. */
export function splitIntoSentences(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const sentences: string[] = [];
  let current = '';

  const tokens = cleaned.split(' ');
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    current = current ? `${current} ${token}` : token;

    const endsSentence = /[.!?]["'”’)\]]*$/.test(token);
    if (!endsSentence) continue;

    const bare = token.replace(/["'”’)\]]+$/g, '');
    const wordBeforeDot = bare.replace(/[.!?]+$/, '').toLowerCase();
    const isAbbrev = ABBREVIATIONS.has(wordBeforeDot) || /^[a-z]$/.test(wordBeforeDot);
    const isEllipsis = bare.endsWith('...');
    const isLast = i === tokens.length - 1;
    const nextToken = tokens[i + 1] ?? '';
    const nextStartsUpperOrNumber = /^[A-Z0-9"'“(]/.test(nextToken);

    if (isLast || (!isAbbrev && !isEllipsis && nextStartsUpperOrNumber)) {
      sentences.push(current.trim());
      current = '';
    }
  }

  if (current.trim()) sentences.push(current.trim());
  return sentences;
}

function buildWords(sentenceText: string, sentenceOffsetInBlock: number, startWordIdx: number): WordSpan[] {
  const words: WordSpan[] = [];
  const regex = /\S+/g;
  let match: RegExpExecArray | null;
  let idx = startWordIdx;
  while ((match = regex.exec(sentenceText)) !== null) {
    words.push({
      index: idx++,
      text: match[0],
      startChar: sentenceOffsetInBlock + match.index,
      endChar: sentenceOffsetInBlock + match.index + match[0].length,
    });
  }
  return words;
}

/**
 * Infers canonical column X anchors from multi-cell visual rows so wrapped continuation lines
 * (like "stack-based." inside a Meaning cell) map cleanly back to the exact column and merge
 * onto their parent row instead of creating broken orphan rows!
 */
function inferColumnAnchors(visualRows: RawLine[][], pageWidth: number): number[] {
  const multiRows = visualRows.filter((r) => r.length >= 2);
  if (multiRows.length === 0) return [];

  // Choose the most frequent multi-cell count (mode) as canonical column count
  const counts = new Map<number, number>();
  for (const r of multiRows) counts.set(r.length, (counts.get(r.length) ?? 0) + 1);
  let targetCols = 2;
  let bestFreq = 0;
  for (const [colCount, freq] of counts) {
    if (freq > bestFreq || (freq === bestFreq && colCount > targetCols)) {
      targetCols = colCount;
      bestFreq = freq;
    }
  }
  if (targetCols < 2 || targetCols > 10) return [];

  // Average the left X edges of rows with exact canonical column count
  const fullRows = multiRows.filter((r) => r.length === targetCols);
  const anchors: number[] = Array(targetCols).fill(0);
  if (fullRows.length > 0) {
    for (let c = 0; c < targetCols; c++) {
      anchors[c] = fullRows.reduce((sum, r) => sum + r[c].xStart, 0) / fullRows.length;
    }
    return anchors;
  }

  // Fallback: evenly spaced buckets across page width
  const tol = Math.max(20, pageWidth * 0.04);
  const clustered: number[] = [];
  for (const r of multiRows) {
    for (const seg of r) {
      const idx = clustered.findIndex((a) => Math.abs(a - seg.xStart) <= tol);
      if (idx === -1) clustered.push(seg.xStart);
    }
  }
  return clustered.sort((a, b) => a - b);
}

function nearestColumnIndex(xStart: number, anchors: number[]): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < anchors.length; i++) {
    const dist = Math.abs(xStart - anchors[i]);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/**
 * Intelligent table parser supporting:
 * - Multi-line wrapped cells inside a single row (merged by column X-anchor proximity)
 * - Optional border-separated rows aligned to shared column anchors
 * - Pipe/tab-delimited ASCII tables
 */
export function tryParseTable(lines: RawLine[], pageWidth: number): TableData | null {
  if (lines.length < 2) return null;

  const visualRows = clusterLinesByY(lines);
  const multiCellRows = visualRows.filter((r) => r.length >= 2);

  if (multiCellRows.length >= 2) {
    const anchors = inferColumnAnchors(visualRows, pageWidth);
    const colCount = anchors.length;
    if (colCount >= 2 && colCount <= 10) {
      const anchorTolerance = Math.max(36, pageWidth * 0.085);
      const mergedRows: string[][] = [];
      let lastRowY = -Infinity;
      let lastRowHeight = 12;

      for (const vRow of visualRows) {
        const rowY = vRow[0].y;
        const rowH = Math.max(...vRow.map((s) => s.height || 12));
        const gapFromPrev = rowY - (lastRowY + lastRowHeight);

        // Assign each segment to its nearest canonical column band
        const assignments = vRow.map((seg) => ({
          col: nearestColumnIndex(seg.xStart, anchors),
          dist: Math.abs(seg.xStart - anchors[nearestColumnIndex(seg.xStart, anchors)]),
          text: seg.text.trim(),
        }));

        // Is this a continuation line wrapping inside a previous row's cell(s)?
        // Example: "stack-based." sitting right below "Operands are implicit, commonly"
        const looksLikeContinuation =
          mergedRows.length > 0 &&
          vRow.length < colCount &&
          assignments.every((a) => a.dist <= anchorTolerance) &&
          gapFromPrev <= Math.max(12, rowH * 1.45) &&
          !assignments.some((a) => a.col === 0 && /^[A-Z]/.test(a.text) && vRow.length >= 2);

        if (looksLikeContinuation) {
          const prev = mergedRows[mergedRows.length - 1];
          for (const a of assignments) {
            if (!a.text) continue;
            if (!prev[a.col]) {
              prev[a.col] = a.text;
            } else if (/[a-zA-Z]-$/.test(prev[a.col]) && /^[a-z]/.test(a.text)) {
              prev[a.col] = prev[a.col].slice(0, -1) + a.text;
            } else {
              prev[a.col] = `${prev[a.col]} ${a.text}`;
            }
          }
          lastRowY = rowY;
          lastRowHeight = rowH;
        } else {
          const cells = Array(colCount).fill('');
          for (const a of assignments) {
            cells[a.col] = cells[a.col] ? `${cells[a.col]} ${a.text}` : a.text;
          }
          mergedRows.push(cells);
          lastRowY = rowY;
          lastRowHeight = rowH;
        }
      }

      if (mergedRows.length >= 2) {
        return {
          headers: mergedRows[0],
          rows: mergedRows.slice(1),
        };
      }
    }
  }

  // Fallback Case 2: pipe/tab separated ASCII tables
  const pipeRows = lines.map((l) => l.text.trim()).filter((t) => t.includes('|') || /\s{3,}/.test(t));
  if (pipeRows.length >= 2 && pipeRows.length >= lines.length * 0.8 && pageWidth > 0) {
    const parsed = pipeRows
      .filter((r) => !/^[\s|\-+:=]+$/.test(r))
      .map((r) =>
        r.includes('|')
          ? r
              .split('|')
              .map((c) => c.trim())
              .filter(Boolean)
          : r.split(/\s{3,}/).map((c) => c.trim()),
      );
    if (parsed.length >= 2 && parsed[0].length >= 2) {
      return { headers: parsed[0], rows: parsed.slice(1) };
    }
  }

  return null;
}

/**
 * Formats an individual table row into intelligent natural speech (with math/RTL normalization),
 * e.g.:
 *   "Row 2. Format: One-address. Meaning: One explicit address; another operand is implicit, often accumulator. Example idea: ADD X means accumulator gets accumulator plus memory at X."
 */
export function formatTableRowForSpeech(
  headers: string[],
  row: string[],
  rowNumber: number,
  mode: TableReadMode,
  mathToSpeech = true,
): string {
  const cleanCell = (raw: string) => {
    const trimmed = raw.trim().replace(/\.$/, '');
    if (!trimmed) return '';
    return mathToSpeech ? convertMathToSpeech(trimmed) : trimmed;
  };

  if (mode === 'normal') {
    return `${row.map(cleanCell).filter(Boolean).join(', ')}.`;
  }

  const cells: string[] = [];
  for (let c = 0; c < Math.max(row.length, headers.length); c++) {
    const val = cleanCell(row[c] ?? '');
    if (!val) continue;
    const header = cleanCell(headers[c] ?? '');
    cells.push(header ? `${header}: ${val}` : val);
  }
  return cells.length > 0 ? `Row ${rowNumber}. ${cells.join('. ')}.` : '';
}

/** Formats an entire table cleanly into spoken summary string. */
export function formatTableForSpeech(
  table: TableData,
  mode: TableReadMode,
  mathToSpeech = true,
): string {
  const cleanHeaders = table.headers.map((h) => h.trim()).filter(Boolean);
  if (mode === 'normal') {
    const headerLine = cleanHeaders.join(', ');
    const bodyLines = table.rows
      .map((r, i) => formatTableRowForSpeech(table.headers, r, i + 1, 'normal', mathToSpeech))
      .filter(Boolean)
      .join(' ');
    return `${headerLine}. ${bodyLines}`.trim();
  }

  const parts: string[] = [];
  if (cleanHeaders.length > 0) {
    parts.push(`Table with ${cleanHeaders.length} columns: ${cleanHeaders.join(', ')}.`);
  }
  table.rows.forEach((row, idx) => {
    const spokenRow = formatTableRowForSpeech(table.headers, row, idx + 1, 'structured', mathToSpeech);
    if (spokenRow) parts.push(spokenRow);
  });
  return parts.join(' ');
}

/** Builds sentence-level reading units per table row so users can pause, rewind, or repeat one row at a time! */
export function buildTableRowSentences(
  table: TableData,
  mode: TableReadMode,
  mathToSpeech: boolean,
  box: BoundingBox,
): SentenceSpan[] {
  const sentences: SentenceSpan[] = [];
  let charCursor = 0;
  let wordCursor = 0;

  const pushSegment = (displayText: string, spokenText: string) => {
    const words = buildWords(displayText, charCursor, wordCursor);
    const startWordIndex = wordCursor;
    wordCursor += words.length;
    sentences.push({
      index: sentences.length,
      text: displayText,
      spokenText,
      startChar: charCursor,
      endChar: charCursor + displayText.length,
      startWordIndex,
      endWordIndex: Math.max(startWordIndex, wordCursor - 1),
      words,
      boxes: [box],
    });
    charCursor += displayText.length + 1;
  };

  const cleanHeaders = table.headers.map((h) => h.trim()).filter(Boolean);
  if (cleanHeaders.length > 0 && mode === 'structured') {
    const intro = `Table (${cleanHeaders.length} columns): ${cleanHeaders.join(', ')}.`;
    pushSegment(intro, mathToSpeech ? convertMathToSpeech(intro) : intro);
  }

  table.rows.forEach((row, idx) => {
    const spoken = formatTableRowForSpeech(table.headers, row, idx + 1, mode, mathToSpeech);
    if (!spoken) return;
    const display = formatTableRowForSpeech(table.headers, row, idx + 1, mode, false);
    pushSegment(display, spoken);
  });

  return sentences;
}

function classifyBlockType(
  lines: RawLine[],
  text: string,
  medianFontSize: number,
  tableData: TableData | null,
): BlockType {
  if (tableData) return 'table';
  const avgFontSize = lines.reduce((s, l) => s + l.fontSize, 0) / lines.length;
  const allBold = lines.every((l) => l.isBold);
  const allMono = lines.every((l) => l.isMonospace);

  if (allMono || (lines.length >= 2 && /^[\s]*[{[(]/.test(text) && /[;{}]/.test(text))) {
    return 'code';
  }
  if (looksLikeEquation(text) && lines.length <= 3) {
    return 'equation';
  }
  if (/^([•●▪◦\-–—*]|\d{1,3}[.)]|[a-zA-Z][.)])\s+/.test(text)) {
    return 'list_item';
  }
  if (
    text.length <= 160 &&
    lines.length <= 3 &&
    (avgFontSize >= medianFontSize * 1.18 || (allBold && avgFontSize >= medianFontSize * 0.98 && !text.endsWith('.')))
  ) {
    return 'heading';
  }
  if (avgFontSize <= medianFontSize * 0.82 && /^(\d+|[*†‡])\s+/.test(text)) {
    return 'footnote';
  }
  return 'paragraph';
}

function joinWrappedLines(lines: RawLine[]): string {
  let result = '';
  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i].text.trim();
    if (!result) {
      result = lineText;
      continue;
    }
    if (/[a-zA-Z]-$/.test(result) && /^[a-z]/.test(lineText)) {
      result = result.slice(0, -1) + lineText;
    } else {
      result += ' ' + lineText;
    }
  }
  return result.replace(/\s+/g, ' ').trim();
}

function unionBox(lines: RawLine[], pageWidth: number, pageHeight: number): BoundingBox {
  const minX = Math.min(...lines.map((l) => l.xStart));
  const minY = Math.min(...lines.map((l) => l.y));
  const maxX = Math.max(...lines.map((l) => l.xEnd));
  const maxY = Math.max(...lines.map((l) => l.y + l.height));
  return {
    x: clamp01(minX / Math.max(1, pageWidth)),
    y: clamp01(minY / Math.max(1, pageHeight)),
    width: clamp01((maxX - minX) / Math.max(1, pageWidth)),
    height: clamp01((maxY - minY) / Math.max(1, pageHeight)),
  };
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
}

function median(values: number[]): number {
  if (values.length === 0) return 12;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

/**
 * Coalesces consecutive raw block groups that clearly belong to the same table
 * (e.g., dark-background header row + padded bordered rows separated by slight vertical gaps,
 * plus single wrapped cell continuation lines).
 */
function coalesceTableGroups(groups: RawLine[][], pageWidth: number): RawLine[][] {
  if (groups.length < 2) return groups;

  const isMultiColGroup = (g: RawLine[]) => clusterLinesByY(g).some((r) => r.length >= 2);
  const result: RawLine[][] = [];
  let i = 0;

  while (i < groups.length) {
    if (!isMultiColGroup(groups[i])) {
      result.push(groups[i]);
      i++;
      continue;
    }

    const combined: RawLine[] = [...groups[i]];
    const anchorCandidates = inferColumnAnchors(clusterLinesByY(combined), pageWidth);
    const tol = Math.max(36, pageWidth * 0.085);
    let lastBottom = Math.max(...combined.map((l) => l.y + l.height));
    let j = i + 1;

    while (j < groups.length) {
      const next = groups[j];
      const nextTop = Math.min(...next.map((l) => l.y));
      const vGap = nextTop - lastBottom;
      const nextRows = clusterLinesByY(next);
      const avgH = Math.max(10, median(next.map((l) => l.height)));

      // Stop if vertical gap is too large (distinct section or prose below table)
      if (vGap > Math.max(40, avgH * 3.8)) break;

      const alignedToAnchors =
        anchorCandidates.length >= 2 &&
        next.every((seg) => anchorCandidates.some((a) => Math.abs(seg.xStart - a) <= tol));

      const looksLikeTableRow = nextRows.some((r) => r.length >= 2) && alignedToAnchors;
      // Single-line continuation cell belonging to the row directly above
      const looksLikeWrappedCell =
        next.length <= anchorCandidates.length &&
        vGap <= avgH * 1.6 &&
        alignedToAnchors &&
        next.every((seg) => seg.xEnd - seg.xStart < pageWidth * 0.55);

      if (looksLikeTableRow || looksLikeWrappedCell) {
        combined.push(...next);
        lastBottom = Math.max(...combined.map((l) => l.y + l.height));
        j++;
      } else {
        break;
      }
    }

    result.push(combined);
    i = j;
  }

  return result;
}

/**
 * Structures raw PDF.js text items for a single page into ordered, classified reading blocks
 * with bounding boxes, sentences, words, math/RTL-to-speech normalization, and intelligent
 * multi-line table detection.
 */
export function structurePageItems(
  items: RawTextItem[],
  options: StructuringOptions,
): StructuredPageResult {
  const { pageIndex, pageWidth, pageHeight, mathToSpeech = true, tableReadMode = 'structured', ocrConfidence } = options;

  const lines = groupItemsIntoLines(items, pageWidth);
  if (lines.length === 0) {
    return { columnCount: 1, extractedText: '', blocks: [] };
  }

  const medianFontSize = median(lines.map((l) => l.fontSize));
  const columnCount = assignColumns(lines, pageWidth);

  lines.sort((a, b) => {
    if (a.column !== b.column) return a.column - b.column;
    if (Math.abs(a.y - b.y) > 3) return a.y - b.y;
    return a.xStart - b.xStart;
  });

  // Group lines into raw blocks inside each column
  const rawBlockGroups: RawLine[][] = [];
  for (const line of lines) {
    const prevGroup = rawBlockGroups[rawBlockGroups.length - 1];
    if (!prevGroup) {
      rawBlockGroups.push([line]);
      continue;
    }
    const prevLine = prevGroup[prevGroup.length - 1];
    const sameColumn = prevLine.column === line.column;
    const verticalGap = line.y - (prevLine.y + prevLine.height);
    const maxLineGap = Math.max(prevLine.height, line.height) * 0.85;
    const fontChange = Math.abs(line.fontSize - prevLine.fontSize) > Math.max(2, medianFontSize * 0.16);
    const isNewListItem = /^([•●▪◦\-–—*]|\d{1,3}[.)])\s+/.test(line.text);
    const prevLooksHeading =
      prevLine.fontSize >= medianFontSize * 1.18 ||
      (prevLine.isBold && prevLine.text.length < 90 && !prevLine.text.endsWith('.'));
    const sameYBand = Math.abs(line.y - prevLine.y) <= Math.max(4, line.height * 0.6);

    if (
      sameColumn &&
      !isNewListItem &&
      (sameYBand || (verticalGap >= -line.height * 0.5 && verticalGap <= maxLineGap && !fontChange && !prevLooksHeading))
    ) {
      prevGroup.push(line);
    } else {
      rawBlockGroups.push([line]);
    }
  }

  // Merge multi-row bordered tables whose rows had slightly larger gaps
  const coalescedGroups = coalesceTableGroups(rawBlockGroups, pageWidth);

  const blocks: StructuredBlock[] = [];
  let paragraphIndex = 0;
  let pageCharCursor = 0;
  const pageTextParts: string[] = [];

  for (let i = 0; i < coalescedGroups.length; i++) {
    const group = coalescedGroups[i];
    const tableData = tryParseTable(group, pageWidth);
    const text = tableData
      ? [tableData.headers.join(' | '), ...tableData.rows.map((r) => r.join(' | '))].join('\n')
      : joinWrappedLines(group);

    if (!text.trim()) continue;

    let type = classifyBlockType(group, text, medianFontSize, tableData);
    const box = unionBox(group, pageWidth, pageHeight);

    if (group.length === 1 && text.length < 100) {
      const isPageNumber = /^(page\s*)?\d+(\s*(of|\/)\s*\d+)?$/i.test(text.trim());
      if (box.y < 0.065 && (isPageNumber || text.length < 75)) {
        type = 'header';
      } else if (box.y + box.height > 0.935 && (isPageNumber || text.length < 75)) {
        type = 'footer';
      }
    }

    const spokenBase = tableData
      ? formatTableForSpeech(tableData, tableReadMode, mathToSpeech)
      : mathToSpeech
        ? convertMathToSpeech(text)
        : text;

    let sentences: SentenceSpan[];
    if (tableData) {
      sentences = buildTableRowSentences(tableData, tableReadMode, mathToSpeech, box);
    } else {
      const rawSentences = splitIntoSentences(text);
      sentences = [];
      let sentenceCharCursor = 0;
      let wordCursor = 0;
      for (let sIdx = 0; sIdx < rawSentences.length; sIdx++) {
        const sText = rawSentences[sIdx];
        const foundPos = text.indexOf(sText, sentenceCharCursor);
        const startChar = foundPos >= 0 ? foundPos : sentenceCharCursor;
        const endChar = startChar + sText.length;
        const words = buildWords(sText, startChar, wordCursor);
        const startWordIndex = wordCursor;
        wordCursor += words.length;
        sentenceCharCursor = endChar;
        const sSpoken = mathToSpeech ? convertMathToSpeech(sText) : sText;

        sentences.push({
          index: sIdx,
          text: sText,
          spokenText: sSpoken,
          startChar,
          endChar,
          startWordIndex,
          endWordIndex: Math.max(startWordIndex, wordCursor - 1),
          words,
          boxes: computeSentenceBoxes(group, startChar, endChar, text.length, pageWidth, pageHeight),
        });
      }
    }

    const pageCharStart = pageCharCursor;
    const pageCharEnd = pageCharStart + text.length;
    pageCharCursor = pageCharEnd + 2;
    pageTextParts.push(text);

    const isReadable = type !== 'header' && type !== 'footer';
    const currentParaIdx = isReadable ? paragraphIndex++ : -1;

    blocks.push({
      id: `p${pageIndex}-b${i}`,
      pageIndex,
      orderIndex: blocks.length,
      type,
      column: group[0].column,
      text,
      spokenText: spokenBase,
      paragraphIndex: currentParaIdx,
      fontSize: group.reduce((s, l) => s + l.fontSize, 0) / group.length,
      isBold: group.every((l) => l.isBold),
      box,
      textHash: hashText(text),
      sentences,
      tableData: tableData ?? undefined,
      pageCharStart,
      pageCharEnd,
      ocrConfidence,
    });
  }

  return {
    columnCount,
    extractedText: pageTextParts.join('\n\n'),
    blocks,
  };
}

function computeSentenceBoxes(
  lines: RawLine[],
  startChar: number,
  endChar: number,
  totalLen: number,
  pageWidth: number,
  pageHeight: number,
): BoundingBox[] {
  if (lines.length === 0 || totalLen <= 0) return [];
  const boxes: BoundingBox[] = [];
  let cursor = 0;

  for (const line of lines) {
    const lineLen = line.text.trim().length + 1;
    const lineStart = cursor;
    const lineEnd = cursor + lineLen;
    cursor = lineEnd;

    if (lineEnd <= startChar || lineStart >= endChar) continue;

    const overlapStart = Math.max(0, startChar - lineStart) / Math.max(1, lineLen);
    const overlapEnd = Math.min(lineLen, endChar - lineStart) / Math.max(1, lineLen);
    const lineWidth = line.xEnd - line.xStart;
    boxes.push({
      x: clamp01((line.xStart + lineWidth * overlapStart) / Math.max(1, pageWidth)),
      y: clamp01(line.y / Math.max(1, pageHeight)),
      width: clamp01((lineWidth * Math.max(0.02, overlapEnd - overlapStart)) / Math.max(1, pageWidth)),
      height: clamp01(line.height / Math.max(1, pageHeight)),
    });
  }

  if (boxes.length === 0) {
    boxes.push(unionBox(lines, pageWidth, pageHeight));
  }
  return boxes;
}

/**
 * Cross-page repeating header/footer detector.
 */
export function markRepeatingHeadersFooters(pages: StructuredBlock[][]): void {
  if (pages.length < 3) return;
  const headerCounts = new Map<string, number>();
  const footerCounts = new Map<string, number>();

  const normalizeEdge = (text: string) => text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();

  for (const blocks of pages) {
    for (const block of blocks) {
      if (block.text.length > 100) continue;
      const key = normalizeEdge(block.text);
      if (block.box.y < 0.09) {
        headerCounts.set(key, (headerCounts.get(key) ?? 0) + 1);
      } else if (block.box.y + block.box.height > 0.91) {
        footerCounts.set(key, (footerCounts.get(key) ?? 0) + 1);
      }
    }
  }

  const threshold = Math.max(2, Math.floor(pages.length * 0.45));
  for (const blocks of pages) {
    let paraIdx = 0;
    for (const block of blocks) {
      if (block.text.length <= 100) {
        const key = normalizeEdge(block.text);
        if (block.box.y < 0.09 && (headerCounts.get(key) ?? 0) >= threshold) {
          block.type = 'header';
        } else if (block.box.y + block.box.height > 0.91 && (footerCounts.get(key) ?? 0) >= threshold) {
          block.type = 'footer';
        }
      }
      block.paragraphIndex = block.type === 'header' || block.type === 'footer' ? -1 : paraIdx++;
    }
  }
}
