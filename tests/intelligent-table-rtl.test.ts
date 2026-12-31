import { describe, expect, it } from 'vitest';
import { convertMathToSpeech } from '../src/modules/document-structuring/mathSpeech';
import { structurePageItems, type RawTextItem } from '../src/modules/document-structuring/structurer';

function seg(str: string, x: number, y: number, width: number, fontName = 'Helvetica'): RawTextItem {
  return { str, x, y, width, height: 11, fontSize: 11, fontName };
}

describe('intelligent multi-line CS table & RTL speech', () => {
  it('speaks Computer Architecture RTL and assembly expressions naturally', () => {
    expect(convertMathToSpeech('ADD X means ACC <- ACC + M[X].')).toBe(
      'ADD X means accumulator gets accumulator plus memory at X.',
    );
    expect(convertMathToSpeech('ADD R1,R2 means R1 <- R1 + R2.')).toBe(
      'ADD R1, R2 means R1 gets R1 plus R2.',
    );
    expect(convertMathToSpeech('Two operand/address fields')).toBe(
      'Two operand or address fields',
    );
  });

  it('merges wrapped multi-line cells into exact columns and emits row-by-row speech', () => {
    // Reproduces the exact layout of the Computer Architecture addressing table screenshot
    const items: RawTextItem[] = [
      // Header bar (slightly padded gap below)
      seg('Format', 36, 100, 60, 'Helvetica-Bold'),
      seg('Meaning', 210, 100, 70, 'Helvetica-Bold'),
      seg('Example idea', 410, 100, 90, 'Helvetica-Bold'),

      // Row 1 (multi-line Meaning wraps "stack-based.")
      seg('Zero-address', 36, 128, 80),
      seg('Operands are implicit, commonly', 210, 128, 160),
      seg('ADD uses top two stack values.', 410, 128, 155),
      seg('stack-based.', 210, 141, 70),

      // Row 2 (multi-line Meaning wraps "implicit, often ACC.")
      seg('One-address', 36, 164, 80),
      seg('One explicit address; another operand is', 210, 164, 175),
      seg('ADD X means ACC <- ACC + M[X].', 410, 164, 165),
      seg('implicit, often ACC.', 210, 177, 95),

      // Row 3 (multi-line Meaning wraps "be destination.")
      seg('Two-address', 36, 200, 80),
      seg('Two operand/address fields; one may also', 210, 200, 175),
      seg('ADD R1,R2 means R1 <- R1 + R2.', 410, 200, 165),
      seg('be destination.', 210, 213, 85),

      // Row 4 (single line)
      seg('Three-address', 36, 236, 85),
      seg('Two source operands and one destination.', 210, 236, 175),
      seg('ADD R1,R2,R3 means R1 <- R2 + R3.', 410, 236, 170),
    ];

    const res = structurePageItems(items, {
      pageIndex: 0,
      pageWidth: 612,
      pageHeight: 792,
      mathToSpeech: true,
      tableReadMode: 'structured',
    });

    const tableBlock = res.blocks.find((b) => b.type === 'table');
    expect(tableBlock).toBeDefined();
    expect(tableBlock?.tableData?.headers).toEqual(['Format', 'Meaning', 'Example idea']);
    expect(tableBlock?.tableData?.rows).toHaveLength(4);

    // Confirm wrapped lines merged cleanly into Meaning column
    expect(tableBlock?.tableData?.rows[0][1]).toBe('Operands are implicit, commonly stack-based.');
    expect(tableBlock?.tableData?.rows[1][1]).toBe('One explicit address; another operand is implicit, often ACC.');
    expect(tableBlock?.tableData?.rows[2][1]).toBe('Two operand/address fields; one may also be destination.');

    // Confirm row-by-row sentence units (intro + 4 rows = 5 units)
    expect(tableBlock?.sentences).toHaveLength(5);
    expect(tableBlock?.sentences[2].spokenText).toContain('Row 2.');
    expect(tableBlock?.sentences[2].spokenText).toContain('accumulator gets accumulator plus memory at X');
    expect(tableBlock?.sentences[3].spokenText).toContain('operand or address');
    expect(tableBlock?.sentences[3].spokenText).toContain('R1 gets R1 plus R2');
  });
});
