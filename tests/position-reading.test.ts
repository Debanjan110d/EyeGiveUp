import { describe, expect, it } from 'vitest';
import { structurePageItems } from '../src/modules/document-structuring/structurer';
import {
  buildReadingPosition,
  findPositionBySelection,
  resolvePositionOnPage,
} from '../src/modules/position-tracker/positionTracker';
import {
  buildPageReadingUnits,
  mapAudioTimeToWord,
  stepParagraph,
  stepUnitsBySeconds,
} from '../src/modules/reading-engine/readingEngine';
import type { DocumentPageRecord } from '../src/modules/types';

function makePage(): DocumentPageRecord {
  const res = structurePageItems(
    [
      { str: 'Chapter 1: Virtual Memory', x: 40, y: 80, width: 280, height: 18, fontSize: 18, fontName: 'Helvetica-Bold' },
      { str: 'Virtual memory gives every process the illusion of a large address space. It separates logical memory from physical RAM.', x: 40, y: 120, width: 500, height: 12, fontSize: 12, fontName: 'Helvetica' },
      { str: 'Paging divides memory into fixed size frames. The page table translates virtual addresses efficiently.', x: 40, y: 160, width: 500, height: 12, fontSize: 12, fontName: 'Helvetica' },
    ],
    { pageIndex: 4, pageWidth: 612, pageHeight: 792 },
  );
  return {
    id: 'doc1:4',
    documentId: 'doc1',
    pageIndex: 4,
    width: 612,
    height: 792,
    columnCount: 1,
    extractedText: res.extractedText,
    structuredBlocks: res.blocks,
    extractionStatus: 'extracted',
    hasSelectableText: true,
  };
}

describe('position-tracker & reading-engine', () => {
  it('resolves exact saved position and recovers cleanly when block IDs shift', () => {
    const page = makePage();
    const targetBlock = page.structuredBlocks[1];
    const saved = buildReadingPosition('doc1', {
      pageIndex: 4,
      block: targetBlock,
      sentenceIndex: 1,
      wordIndex: targetBlock.sentences[1].startWordIndex + 1,
      characterOffset: targetBlock.sentences[1].startChar,
      precision: 'word-boundary',
      lastWord: 'separates',
    });

    const exact = resolvePositionOnPage(saved, page);
    expect(exact?.recovered).toBe(false);
    expect(exact?.block.id).toBe(targetBlock.id);
    expect(exact?.sentenceIndex).toBe(1);

    // Simulate shifted blockId after re-extraction
    const shifted = { ...saved, blockId: 'old-id-99' };
    const recovered = resolvePositionOnPage(shifted, page);
    expect(recovered?.recovered).toBe(true);
    expect(recovered?.block.text).toBe(targetBlock.text);
  });

  it('matches selected text back to the correct sentence', () => {
    const page = makePage();
    const found = findPositionBySelection(page, 'translates virtual addresses');
    expect(found).not.toBeNull();
    expect(found?.block.text).toContain('Paging divides memory');
  });

  it('steps paragraphs, seconds, and maps audio timestamps across words', () => {
    const page = makePage();
    const units = buildPageReadingUnits(page, {
      skipHeadersFooters: true,
      mathToSpeech: true,
      tableReadMode: 'structured',
    });
    expect(units.length).toBeGreaterThanOrEqual(4);

    const nextP = stepParagraph(units, 1, 1);
    expect(units[nextP.targetIndex].block.text).toContain('Paging divides memory');

    const back = stepUnitsBySeconds(units, units.length - 1, -10, 1.0);
    expect(back.targetIndex).toBeLessThan(units.length - 1);

    const words = units[1].sentence.words;
    expect(mapAudioTimeToWord(words, 0, 5)?.index).toBe(words[0].index);
    expect(mapAudioTimeToWord(words, 5, 5)?.index).toBe(words[words.length - 1].index);
    expect(mapAudioTimeToWord(words, 2.5, 5)).not.toBeNull();
  });
});
