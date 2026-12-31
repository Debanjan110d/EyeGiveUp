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
  '←': ' gets ',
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

const MATH_SIGNAL_REGEX = /[±×÷≤≥≠≈≡∞∈∉⊂⊆∪∩∑∏∫∂∇√∀∃⇒⇔→←⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉α-ωΑ-Ω^]|<-|->/;

/** Common prose abbreviations / word pairs separated by `/` that should read naturally as "or". */
const PROSE_SLASH_KEEP = new Set(['i/o', 'n/a', 'w/o', 'c/c', 'tcp/ip', 'os/2', 'and/or']);

export function looksLikeEquation(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 3 || trimmed.length > 260) return false;
  const mathHits = (trimmed.match(/[=+\-*/^<>±×÷≤≥≠≈∑∫√∂←α-ωΑ-Ω⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]/g) || []).length;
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
 * Normalizes Computer Architecture, Assembly, and Register Transfer Language (RTL)
 * expressions commonly found in CS textbooks, e.g.:
 *   "ADD X means ACC <- ACC + M[X]." -> "add X means accumulator gets accumulator plus memory at X."
 *   "ADD R1,R2 means R1 <- R1 + R2." -> "add R1, R2 means R1 gets R1 plus R2."
 */
function normalizeCsAndRtlNotation(input: string): string {
  let out = input;
  const hasRtlContext =
    /<-|←|\b(?:ACC|ALU|MAR|MDR|M\[[A-Za-z0-9]+\]|R[0-9]|PC|IR|SP)\b/.test(out);

  // ASCII RTL assignment arrows (e.g. "R1 <- R2 + R3", "ACC <- ACC + M[X]")
  out = out.replace(/\s*<-\s*/g, ' gets ');
  out = out.replace(/\s*←\s*/g, ' gets ');
  out = out.replace(/\s*->\s*/g, ' becomes ');
  out = out.replace(/\s*=>\s*/g, ' implies ');
  out = out.replace(/\s*<=\s*/g, ' is less than or equal to ');
  out = out.replace(/\s*>=\s*/g, ' is greater than or equal to ');
  out = out.replace(/\s*!=\s*/g, ' does not equal ');

  // Memory addressing notation M[X] or Mem[addr] -> "memory at X"
  out = out.replace(/\b(?:Mem|M)\[([^\]]+)\]/g, 'memory at $1');

  // Register shorthand when accompanied by commas without spaces (e.g. "R1,R2,R3" -> "R1, R2, R3")
  out = out.replace(/\b(R\d+)\s*,\s*(R\d+)/g, '$1, $2');
  out = out.replace(/\b(R\d+)\s*,\s*(R\d+)/g, '$1, $2'); // second pass for 3-address R1,R2,R3

  // Common uppercase hardware registers (only expand exact uppercase tokens!)
  out = out.replace(/\bACC\b/g, 'accumulator');
  out = out.replace(/\bMAR\b/g, 'memory address register');
  out = out.replace(/\bMDR\b/g, 'memory data register');

  // Expand uppercase assembly opcodes cleanly ONLY when used in an instruction/RTL context
  if (hasRtlContext || /\b(?:ADD|SUB|MUL|DIV|MOV|LOAD|STORE|LDA|STA|PUSH|POP)\s+[A-Z0-9]/.test(out)) {
    const opcodeMap: Record<string, string> = {
      ADD: 'ADD',
      SUB: 'subtract',
      MUL: 'multiply',
      DIV: 'divide',
      MOV: 'move',
      LDA: 'load accumulator',
      STA: 'store accumulator',
      JMP: 'jump to',
      CMP: 'compare',
    };
    out = out.replace(/\b(ADD|SUB|MUL|DIV|MOV|LDA|STA|JMP|CMP)\b/g, (tok) => opcodeMap[tok] ?? tok);
  }

  return out;
}

/**
 * Converts common mathematical expressions, CS/RTL notation, Greek letters, exponents,
 * subscripts, prose slashes, and fractions into natural spoken English while keeping prose intact.
 */
export function convertMathToSpeech(input: string): string {
  let out = input;

  // Step 1: Computer Architecture / Assembly / RTL notation
  out = normalizeCsAndRtlNotation(out);

  // Step 2: Unicode superscripts (e.g. x² -> x squared)
  out = out.replace(/([A-Za-z0-9)\]])([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ]+)/g, (_m, base: string, sup: string) => {
    const decoded = Array.from(sup)
      .map((ch) => SUPERSCRIPT_MAP[ch] ?? ch)
      .join('');
    return `${base}${speakExponent(decoded)}`;
  });

  // Step 3: Unicode subscripts (e.g. x₁ -> x sub 1)
  out = out.replace(/([A-Za-z)\]])([₀₁₂₃₄₅₆₇₈₉₊₋ₙᵢⱼₖₓ]+)/g, (_m, base: string, sub: string) => {
    const decoded = Array.from(sub)
      .map((ch) => SUBSCRIPT_MAP[ch] ?? ch)
      .join('');
    return `${base} sub ${decoded.trim()}`;
  });

  // Step 4: Caret exponents (e.g. x^2, (a+b)^n)
  out = out.replace(/([A-Za-z0-9)\]])\^(\{[^}]+\}|\([^)]+\)|-?[A-Za-z0-9]+)/g, (_m, base: string, rawExp: string) => {
    const exp = rawExp.replace(/^[{(]|[})]$/g, '');
    return `${base}${speakExponent(exp)}`;
  });

  // Step 5: Underscore subscripts in short math tokens (e.g. x_i, a_0)
  out = out.replace(/\b([A-Za-z]{1,2})_([A-Za-z0-9]{1,3})\b/g, '$1 sub $2');

  // Step 6: Big-O notation
  out = out.replace(/\bO\(([^)]+)\)/g, (_m, inner: string) => {
    const spokenInner = inner
      .replace(/log\s*n/gi, 'log n')
      .replace(/n\s*\^?\s*2/gi, 'n squared')
      .replace(/n\s*\^?\s*3/gi, 'n cubed')
      .replace(/\*/g, ' times ');
    return `big O of ${spokenInner}`;
  });

  // Step 7: Prose word/word slashes like "operand/address" -> "operand or address"
  out = out.replace(/\b([A-Za-z]{2,})\/([A-Za-z]{2,})\b/g, (match, left: string, right: string) => {
    const lower = `${left}/${right}`.toLowerCase();
    if (PROSE_SLASH_KEEP.has(lower)) return match;
    if (lower === 'and/or') return 'and or';
    return `${left} or ${right}`;
  });

  // Step 8: Numeric fractions (skip dates like 12/31/2026)
  out = out.replace(/(?<![/\d])(\d+)\s*\/\s*(\d+)(?![/\d])/g, '$1 over $2');

  // Step 9: Short variable fractions (e.g. a/b)
  out = out.replace(/\b([a-zA-Z])\s*\/\s*([a-zA-Z])\b/g, (match, num: string, den: string) => {
    const lower = `${num}/${den}`.toLowerCase();
    if (PROSE_SLASH_KEEP.has(lower)) return match;
    return `${num} over ${den}`;
  });

  // Step 10: sqrt(x)
  out = out.replace(/\bsqrt\s*\(([^)]+)\)/gi, 'square root of $1');

  // Step 11: Mathematical operators & symbols
  for (const [symbol, spoken] of Object.entries(OPERATOR_MAP)) {
    if (out.includes(symbol)) {
      out = out.split(symbol).join(spoken);
    }
  }

  // Step 12: Greek letters
  out = out.replace(/[α-ωΑ-Ωϵϑϕς]/g, (ch) => {
    const name = GREEK_MAP[ch];
    return name ? ` ${name} ` : ch;
  });

  // Step 13: Binary equation operators (+, =, <, >) surrounded by math/register tokens
  out = out.replace(/(?<=[A-Za-z0-9)\]])\s*=\s*(?=[A-Za-z0-9(\-\[])/g, ' equals ');
  out = out.replace(/(?<=[A-Za-z0-9)\]])\s*\+\s*(?=[A-Za-z0-9(\[])/g, ' plus ');
  out = out.replace(/(?<=[A-Za-z0-9)\]])\s*-\s*(?=[A-Za-z0-9(\[])/g, (match, _offset: number, full: string) => {
    if (match.includes(' ') || looksLikeEquation(full)) return ' minus ';
    return match;
  });
  out = out.replace(/(?<=[A-Za-z0-9)\]])\s*<\s*(?=[A-Za-z0-9(\[])/g, ' is less than ');
  out = out.replace(/(?<=[A-Za-z0-9)\]])\s*>\s*(?=[A-Za-z0-9(\[])/g, ' is greater than ');

  return out
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:?!])/g, '$1')
    .trim();
}
