/**
 * Fast, deterministic FNV-1a 32-bit hash for text blocks and paragraphs.
 * Used to detect content shifts when resuming a saved position.
 */
export function hashText(input: string): string {
  const normalized = input.replace(/\s+/g, ' ').trim().toLowerCase();
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Computes a SHA-256 fingerprint of a PDF binary (first/last chunks + size for huge files
 * so fingerprinting a 200 MB textbook stays nearly instantaneous).
 */
export async function fingerprintPdfBuffer(buffer: ArrayBuffer): Promise<string> {
  const size = buffer.byteLength;
  const sampleLimit = 512 * 1024; // 512 KB head + 512 KB tail for huge files
  let sample: Uint8Array;

  if (size <= sampleLimit * 2) {
    sample = new Uint8Array(buffer);
  } else {
    const head = new Uint8Array(buffer, 0, sampleLimit);
    const tail = new Uint8Array(buffer, size - sampleLimit, sampleLimit);
    const sizeBytes = new TextEncoder().encode(`|len:${size}|`);
    sample = new Uint8Array(head.length + sizeBytes.length + tail.length);
    sample.set(head, 0);
    sample.set(sizeBytes, head.length);
    sample.set(tail, head.length + sizeBytes.length);
  }

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(sample);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    const bytes = new Uint8Array(digest);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  // Fallback non-crypto fingerprint (only if SubtleCrypto unavailable in test env)
  let h = 0x811c9dc5;
  for (let i = 0; i < sample.length; i++) {
    h ^= sample[i];
    h = Math.imul(h, 0x01000193);
  }
  return `fnv-${size}-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export function normalizeForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
