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

/** Groups positioned PDF text items into logical horizontal lines. */
export function groupItemsIntoLines(items: RawTextItem[], pageWidth: number): RawLine[] {
  const valid = items.filter((it) => it.str && it.str.length > 0 && it.str !== '\u0000');
  if (valid.length === 0) return [];

  // Sort roughly top-to-bottom, then left-to-right
  const sorted = [...valid].sort((a, b) => {
    const yDiff = a.y - b.y;
    if (Math.abs(yDiff) > Math.max(2, Math.min(a.height, b.height) * 0.45)) return yDiff;
    return a.x - b.x;
  });

  // First group items sharing the same baseline band, then split wide horizontal gaps
  // inside the same baseline if they look like distinct columns (gutter > 4.5% of page width).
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

  const gutterThreshold = Math.max(28, pageWidth * 0.048);
  const lines: RawLine[] = [];

  for (const group of baselineGroups) {
    group.sort((a, b) => a.x - b.x);
    const segments: RawTextItem[][] = [[group[0]]];

    for (let i = 1; i < group.length; i++) {
      const prev = group[i - 1];
      const curr = group[i];
      const gap = curr.x - (prev.x + prev.width);
      // Split across wide horizontal column gutters when both sides hold real text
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

/**
 * Detects whether a page uses 1-column or 2-column layout via X-center occupancy
 * and vertical gutter analysis. Returns the column count and assigns `.column`.
 */
export function assignColumns(lines: RawLine[], pageWidth: number): number {
  if (lines.length < 6 || pageWidth <= 0) return 1;

  const mid = pageWidth * 0.5;
  const leftBandEnd = pageWidth * 0.48;
  const rightBandStart = pageWidth * 0.52;

  const leftOnly = lines.filter((l) => l.xEnd <= pageWidth * 0.51 && l.text.length >= 12);
  const rightOnly = lines.filter((l) => l.xStart >= pageWidth * 0.49 && l.text.length >= 12);
  const spanning = lines.filter((l) => l.xStart < leftBandEnd && l.xEnd > rightBandStart && l.xEnd - l.xStart > pageWidth * 0.55);

  const hasTwoColumns =
    leftOnly.length >= 3 &&
    rightOnly.length >= 3 &&
    spanning.length < (leftOnly.length + rightOnly.length) * 0.45;

  if (!hasTwoColumns) {
    for (const line of lines) line.column = 0;
    return 1;
  }

  for (const line of lines) {
    const width = line.xEnd - line.xStart;
    if (width > pageWidth * 0.58 && line.xStart < pageWidth * 0.35 && line.xEnd > pageWidth * 0.65) {
      // Full-width title/abstract spanning above or below columns stays in column 0 / 2
      const avgY = line.y;
      const firstColLineY = Math.min(...leftOnly.map((l) => l.y), ...rightOnly.map((l) => l.y));
      line.column = avgY < firstColLineY ? -1 : 3;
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

    // Do not split on decimal numbers or single initials (e.g. "3.14", "J.")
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

/** Detects whether consecutive lines form a simple columnar table on a shared baseline band. */
function tryParseTable(lines: RawLine[], pageWidth: number): TableData | null {
  if (lines.length < 2) return null;

  // Group lines by baseline Y
  const rowMap: RawLine[][] = [];
  const sorted = [...lines].sort((a, b) => a.y - b.y || a.xStart - b.xStart);
  for (const line of sorted) {
    const lastRow = rowMap[rowMap.length - 1];
    if (lastRow && Math.abs(line.y - lastRow[0].y) <= Math.max(4, line.height * 0.6)) {
      lastRow.push(line);
    } else {
      rowMap.push([line]);
    }
  }

  // Case 1: multiple cell segments per Y baseline
  const multiCellRows = rowMap.filter((r) => r.length >= 2);
  if (multiCellRows.length >= 2 && multiCellRows.length >= rowMap.length * 0.7) {
    const colCount = Math.max(...multiCellRows.map((r) => r.length));
    if (colCount >= 2 && colCount <= 10) {
      const normalizedRows = rowMap.map((row) => {
        const sortedRow = row.sort((a, b) => a.xStart - b.xStart).map((c) => c.text.trim());
        while (sortedRow.length < colCount) sortedRow.push('');
        return sortedRow;
      });
      return {
        headers: normalizedRows[0],
        rows: normalizedRows.slice(1),
      };
    }
  }

  // Case 2: pipe/tab separated ASCII tables
  const pipeRows = lines.map((l) => l.text.trim()).filter((t) => t.includes('|') || /\s{3,}/.test(t));
  if (pipeRows.length >= 2 && pipeRows.length >= lines.length * 0.8 && pageWidth > 0) {
    const parsed = pipeRows
      .filter((r) => !/^[\s|\-+:=]+$/.test(r))
      .map((r) => (r.includes('|') ? r.split('|').map((c) => c.trim()).filter(Boolean) : r.split(/\s{3,}/).map((c) => c.trim())));
    if (parsed.length >= 2 && parsed[0].length >= 2) {
      return { headers: parsed[0], rows: parsed.slice(1) };
    }
  }

  return null;
}

export function formatTableForSpeech(table: TableData, mode: TableReadMode): string {
  if (mode === 'normal') {
    const headerLine = table.headers.filter(Boolean).join(', ');
    const bodyLines = table.rows.map((r) => r.filter(Boolean).join(', ')).join('. ');
    return `${headerLine}. ${bodyLines}.`;
  }

  const parts: string[] = [];
  const hasHeaders = table.headers.some((h) => h.trim().length > 0);
  if (hasHeaders) {
    parts.push(`Table with columns: ${table.headers.filter(Boolean).join(', ')}.`);
  }
  table.rows.forEach((row, idx) => {
    const cells: string[] = [];
    for (let c = 0; c < Math.max(row.length, table.headers.length); c++) {
      const val = (row[c] ?? '').trim();
      if (!val) continue;
      const header = (table.headers[c] ?? '').trim();
      cells.push(header ? `${header}: ${val}` : val);
    }
    if (cells.length > 0) {
      parts.push(`Row ${idx + 1}. ${cells.join('. ')}.`);
    }
  });
  return parts.join(' ');
}

function classifyBlockType(lines: RawLine[], text: string, medianFontSize: number, tableData: TableData | null): BlockType {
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
    // De-hyphenate line-broken English words (e.g. "algo-" + "rithm" -> "algorithm")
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
 * Structures raw PDF.js text items for a single page into ordered, classified reading blocks
 * with bounding boxes, sentences, words, math-to-speech normalization, and table support.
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

  // Order lines by column (-1 spanning header/title, 0 left, 1 right, 3 spanning footer/end) then Y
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
    const prevLooksHeading = prevLine.fontSize >= medianFontSize * 1.18 || (prevLine.isBold && prevLine.text.length < 90 && !prevLine.text.endsWith('.'));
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

  // Merge adjacent multi-column-gap row groups into table candidates when in margin-less flow
  const blocks: StructuredBlock[] = [];
  let paragraphIndex = 0;
  let pageCharCursor = 0;
  const pageTextParts: string[] = [];

  for (let i = 0; i < rawBlockGroups.length; i++) {
    const group = rawBlockGroups[i];
    const tableData = tryParseTable(group, pageWidth);
    const text = tableData
      ? [tableData.headers.join(' | '), ...tableData.rows.map((r) => r.join(' | '))].join('\n')
      : joinWrappedLines(group);

    if (!text.trim()) continue;

    let type = classifyBlockType(group, text, medianFontSize, tableData);
    const box = unionBox(group, pageWidth, pageHeight);

    // Margin band heuristics for single-line page numbers / running headers
    if (group.length === 1 && text.length < 100) {
      const isPageNumber = /^(page\s*)?\d+(\s*(of|\/)\s*\d+)?$/i.test(text.trim());
      if (box.y < 0.065 && (isPageNumber || text.length < 75)) {
        type = 'header';
      } else if (box.y + box.height > 0.935 && (isPageNumber || text.length < 75)) {
        type = 'footer';
      }
    }

    const spokenBase = tableData
      ? formatTableForSpeech(tableData, tableReadMode)
      : mathToSpeech
        ? convertMathToSpeech(text)
        : text;

    const rawSentences = tableData ? [spokenBase] : splitIntoSentences(text);
    const sentences: SentenceSpan[] = [];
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

      const sSpoken = tableData
        ? sText
        : mathToSpeech
          ? convertMathToSpeech(sText)
          : sText;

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

    // Interpolate X span inside the line when the sentence starts/ends mid-line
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
 * Identifies short lines that appear at the top/bottom margin of >= 3 pages (or >= 50% of pages)
 * and tags them as 'header' / 'footer' so playback skips them by default.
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
