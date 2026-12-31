import { describe, expect, it } from 'vitest';
import { convertMathToSpeech, looksLikeEquation } from '../src/modules/document-structuring/mathSpeech';

describe('mathSpeech', () => {
  it('converts Pythagorean theorem to natural spoken English', () => {
    expect(convertMathToSpeech('x² + y² = z²')).toBe(
      'x squared plus y squared equals z squared',
    );
  });

  it('converts Greek letters, operators, subscripts, and Big-O', () => {
    expect(convertMathToSpeech('α + β ≤ γ')).toContain('alpha plus beta less than or equal to gamma');
    expect(convertMathToSpeech('x₁ ≠ x₂')).toContain('x sub 1 does not equal x sub 2');
    expect(convertMathToSpeech('O(n log n)')).toBe('big O of n log n');
    expect(convertMathToSpeech('a^3 + b^n')).toContain('a cubed plus b to the power of n');
    expect(convertMathToSpeech('1/2')).toBe('1 over 2');
  });

  it('detects equations without misclassifying regular sentences', () => {
    expect(looksLikeEquation('x² + y² = z²')).toBe(true);
    expect(looksLikeEquation('∑ xᵢ ≤ ∞')).toBe(true);
    expect(looksLikeEquation('The algorithm finishes reading the textbook quickly.')).toBe(false);
  });
});
