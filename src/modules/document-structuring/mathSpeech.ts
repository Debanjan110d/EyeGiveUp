const SUPERSCRIPT_MAP: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': ' plus ',
  '⁻': ' minus ',
  'ⁿ': 'n',
  'ⁱ': 'i',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '₊': ' plus ',
  '₋': ' minus ',
  'ₙ': 'n',
  'ᵢ': 'i',
  'ⱼ': 'j',
  'ₖ': 'k',
  'ₓ': 'x',
};

const GREEK_MAP: Record<string, string> = {
  α: 'alpha',
  β: 'beta',
  γ: 'gamma',
  δ: 'delta',
  ε: 'epsilon',
  ϵ: 'epsilon',
  ζ: 'zeta',
  η: 'eta',
  θ: 'theta',
  ϑ: 'theta',
  ι: 'iota',
  κ: 'kappa',
  λ: 'lambda',
  μ: 'mu',
  ν: 'nu',
  ξ: 'xi',
  π: 'pi',
  ρ: 'rho',
  σ: 'sigma',
  ς: 'sigma',
  τ: 'tau',
  υ: 'upsilon',
  φ: 'phi',
  ϕ: 'phi',
  χ: 'chi',
  ψ: 'psi',
  ω: 'omega',
  Α: 'capital alpha',
  Β: 'capital beta',
  Γ: 'capital gamma',
  Δ: 'delta',
  Θ: 'capital theta',
  Λ: 'capital lambda',
  Ξ: 'capital xi',
  Π: 'capital pi',
  Σ: 'sigma',
  Φ: 'capital phi',
  Ψ: 'capital psi',
  Ω: 'omega',
};

const OPERATOR_MAP: Record<string, string> = {
  '±': ' plus or minus ',
  '∓': ' minus or plus ',
  '×': ' times ',
  '÷': ' divided by ',
  '·': ' dot ',
  '≤': ' less than or equal to ',
  '≥': ' greater than or equal to ',
  '≠': ' does not equal ',
  '≈': ' is approximately equal to ',
  '≡': ' is congruent to ',
  '∝': ' is proportional to ',
  '∞': ' infinity ',
  '∈': ' is an element of ',
  '∉': ' is not an element of ',
  '⊂': ' is a subset of ',
  '⊆': ' is a subset of or equal to ',
  '⊃': ' is a superset of ',
  '∪': ' union ',
  '∩': ' intersection ',
  '∅': ' the empty set ',
  '∀': ' for all ',
  '∃': ' there exists ',
  '∄': ' there does not exist ',
  '⇒': ' implies ',
  '⇔': ' if and only if ',
  '→': ' tends to ',
  '←': ' assigned from ',
  '↔': ' corresponds to ',
  '∑': ' the sum of ',
  '∏': ' the product of ',
  '∫': ' the integral of ',
  '∬': ' the double integral of ',
  '∂': ' partial derivative of ',
  '∇': ' nabla ',
  '√': ' square root of ',
  '∛': ' cube root of ',
  '°': ' degrees ',
  '′': ' prime ',
  '″': ' double prime ',
  '∴': ' therefore ',
  '∵': ' because ',
  '⊥': ' perpendicular to ',
  '∥': ' parallel to ',
  '∧': ' and ',
  '∨': ' or ',
  '¬': ' not ',
  '⊕': ' xor ',
};

const MATH_SIGNAL_REGEX = /[±×÷≤≥≠≈≡∞∈∉⊂⊆∪∩∑∏∫∂∇√∀∃⇒⇔→⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉α-ωΑ-Ω^]/;

export function looksLikeEquation(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 3 || trimmed.length > 260) return false;
  const mathHits = (trimmed.match(/[=+\-*/^<>±×÷≤≥≠≈∑∫√∂α-ωΑ-Ω⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]/g) || []).length;
  const wordHits = (trimmed.match(/[A-Za-z]{4,}/g) || []).length;
  if (MATH_SIGNAL_REGEX.test(trimmed) && mathHits >= 2 && wordHits <= 4) return true;
  if (trimmed.includes('=') && mathHits >= 2 && trimmed.length < 100 && wordHits <= 5) return true;
  return false;
}

function speakExponent(exp: string): string {
  const clean = exp.trim();
  if (clean === '2') return ' squared';
  if (clean === '3') return ' cubed';
  return ` to the power of ${clean}`;
}

/**
 * Converts common mathematical expressions, symbols, Greek letters, exponents,
 * subscripts, and fractions into natural spoken English while leaving ordinary prose intact.
 */
export function convertMathToSpeech(input: string): string {
  let out = input;

  // Normalize Unicode superscripts (e.g. x² -> x squared, xⁿ -> x to the power of n)
  out = out.replace(/([A-Za-z0-9)\]])([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ]+)/g, (_m, base: string, sup: string) => {
    const decoded = Array.from(sup)
      .map((ch) => SUPERSCRIPT_MAP[ch] ?? ch)
      .join('');
    return `${base}${speakExponent(decoded)}`;
  });

  // Normalize Unicode subscripts (e.g. x₁ -> x sub 1, xᵢ -> x sub i)
  out = out.replace(/([A-Za-z)\]])([₀₁₂₃₄₅₆₇₈₉₊₋ₙᵢⱼₖₓ]+)/g, (_m, base: string, sub: string) => {
    const decoded = Array.from(sub)
      .map((ch) => SUBSCRIPT_MAP[ch] ?? ch)
      .join('');
    return `${base} sub ${decoded.trim()}`;
  });

  // Caret exponents like x^2, (a+b)^n, 10^6
  out = out.replace(/([A-Za-z0-9)\]])\^(\{[^}]+\}|\([^)]+\)|-?[A-Za-z0-9]+)/g, (_m, base: string, rawExp: string) => {
    const exp = rawExp.replace(/^[{(]|[})]$/g, '');
    return `${base}${speakExponent(exp)}`;
  });

  // Underscore subscripts in math-like tokens (e.g. x_i, a_0) avoiding snake_case identifiers of 3+ char words
  out = out.replace(/\b([A-Za-z]{1,2})_([A-Za-z0-9]{1,3})\b/g, '$1 sub $2');

  // Common Big-O notation
  out = out.replace(/\bO\(([^)]+)\)/g, (_m, inner: string) => {
    const spokenInner = inner
      .replace(/log\s*n/gi, 'log n')
      .replace(/n\s*\^?\s*2/gi, 'n squared')
      .replace(/n\s*\^?\s*3/gi, 'n cubed')
      .replace(/\*/g, ' times ');
    return `big O of ${spokenInner}`;
  });

  // Numeric fractions like 3/4 or 1/2 (skip date-like 12/31/2026)
  out = out.replace(/(?<![/\d])(\d+)\s*\/\s*(\d+)(?![/\d])/g, '$1 over $2');

  // Variable fractions like a/b when in short math expressions
  out = out.replace(/\b([a-zA-Z])\s*\/\s*([a-zA-Z])\b/g, (match, num: string, den: string) => {
    const lower = `${num}/${den}`.toLowerCase();
    // Keep common prose slashes readable
    if (lower === 'i/o' || lower === 'n/a' || lower === 'w/o' || lower === 'c/c') {
      return match;
    }
    return `${num} over ${den}`;
  });

  // Square root notation sqrt(x)
  out = out.replace(/\bsqrt\s*\(([^)]+)\)/gi, 'square root of $1');

  // Mathematical operators & symbols
  for (const [symbol, spoken] of Object.entries(OPERATOR_MAP)) {
    if (out.includes(symbol)) {
      out = out.split(symbol).join(spoken);
    }
  }

  // Greek letters (standalone or inside formulas)
  out = out.replace(/[α-ωΑ-Ωϵϑϕς]/g, (ch) => {
    const name = GREEK_MAP[ch];
    return name ? ` ${name} ` : ch;
  });

  // Binary equation operators (+, =, <, >) surrounded by math tokens
  out = out.replace(/(?<=[A-Za-z0-9)\]])\s*=\s*(?=[A-Za-z0-9(\-\[])/g, ' equals ');
  out = out.replace(/(?<=[A-Za-z0-9)\]])\s*\+\s*(?=[A-Za-z0-9(\[])/g, ' plus ');
  out = out.replace(/(?<=[A-Za-z0-9)\]])\s*-\s*(?=[A-Za-z0-9(\[])/g, (match, _offset: number, full: string) => {
    // Only convert hyphen to "minus" if surrounded by spaces or in an equation context
    if (match.includes(' ') || looksLikeEquation(full)) return ' minus ';
    return match;
  });
  out = out.replace(/(?<=[A-Za-z0-9)\]])\s*<\s*(?=[A-Za-z0-9(\[])/g, ' is less than ');
  out = out.replace(/(?<=[A-Za-z0-9)\]])\s*>\s*(?=[A-Za-z0-9(\[])/g, ' is greater than ');

  // Normalize extra whitespace without disturbing punctuation spacing
  return out
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:?!])/g, '$1')
    .trim();
}
