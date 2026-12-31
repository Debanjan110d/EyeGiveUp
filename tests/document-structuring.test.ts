import { describe, expect, it } from 'vitest';
import {
  formatTableForSpeech,
  markRepeatingHeadersFooters,
  splitIntoSentences,
  structurePageItems,
  type RawTextItem,
} from '../src/modules/document-structuring/structurer';

function item(str: string, x: number, y: number, width = 120, fontSize = 11, fontName = 'Helvetica'): RawTextItem {
  return { str, x, y, width, height: fontSize, fontSize, fontName };
}

describe('document-structuring', () => {
  it('splits sentences while preserving abbreviations and decimals', () => {
    const sentences = splitIntoSentences(
      'Dr. Smith measured 3.14 seconds in Fig. 2. Then the process finished! Was it fast?',
    );
    expect(sentences).toHaveLength(3);
    expect(sentences[0]).toContain('Dr. Smith');
    expect(sentences[0]).toContain('Fig. 2.');
    expect(sentences[1]).toBe('Then the process finished!');
    expect(sentences[2]).toBe('Was it fast?');
  });

  it('orders two-column academic pages left column first then right column', () => {
    const items: RawTextItem[] = [
      // Left column
      item('Left line one of research paper', 40, 100, 210),
      item('Left line two continues here.', 40, 118, 210),
      item('Left line three finishes thought.', 40, 136, 210),
      item('Left line four starts next part.', 40, 160, 210),
      // Right column
      item('Right column line one starts here', 330, 100, 210),
      item('Right column line two continues.', 330, 118, 210),
      item('Right column line three follows.', 330, 136, 210),
      item('Right column line four ends page.', 330, 160, 210),
    ];

    const result = structurePageItems(items, {
      pageIndex: 0,
      pageWidth: 612,
      pageHeight: 792,
    });

    expect(result.columnCount).toBe(2);
    const fullOrder = result.blocks.map((b) => b.text).join(' ');
    expect(fullOrder.indexOf('Left line four')).toBeLessThan(fullOrder.indexOf('Right column line one'));
  });

  it('detects repeating headers and footers across multiple pages', () => {
    const makePage = (p: number) =>
      structurePageItems(
        [
          item('Operating Systems Textbook', 40, 20, 220, 9),
          item(`Unique body paragraph on page ${p}.`, 40, 200, 300, 12),
          item(`Page ${p} of 200`, 260, 760, 100, 9),
        ],
        { pageIndex: p, pageWidth: 612, pageHeight: 792 },
      ).blocks;

    const pages = [makePage(0), makePage(1), makePage(2), makePage(3)];
    markRepeatingHeadersFooters(pages);

    expect(pages[1][0].type).toBe('header');
    expect(pages[1][2].type).toBe('footer');
    expect(pages[1][1].paragraphIndex).toBe(0);
  });

  it('formats structured tables meaningfully for speech', () => {
    const speech = formatTableForSpeech(
      {
        headers: ['Algorithm', 'Time complexity'],
        rows: [['Merge sort', 'n log n'], ['Bubble sort', 'n squared']],
      },
      'structured',
    );
    expect(speech).toContain('Row 1. Algorithm: Merge sort. Time complexity: n log n.');
    expect(speech).toContain('Row 2. Algorithm: Bubble sort. Time complexity: n squared.');
  });
});
