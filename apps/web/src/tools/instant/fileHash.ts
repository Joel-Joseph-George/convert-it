import type { InstantOutput, InstantTool } from './types';

export const HASH_ALGORITHMS = ['SHA-256', 'SHA-1', 'SHA-512'] as const;
export type HashAlgorithm = (typeof HASH_ALGORITHMS)[number];

export function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashBytes(data: BufferSource, algorithm: HashAlgorithm): Promise<string> {
  return toHex(await crypto.subtle.digest(algorithm, data));
}

/** Lowercase hex, without spaces, colons or a leading "sha256:" style tag. */
export function normalizeHash(text: string): string {
  return text
    .trim()
    .replace(/^(sha-?(1|256|512))[:=\s]+/i, '')
    .replace(/[\s:]/g, '')
    .toLowerCase();
}

/** Which algorithms to show for an option value: 'all' or one of them. */
export function algorithmsFor(choice: unknown): HashAlgorithm[] {
  const one = HASH_ALGORITHMS.find((a) => a === choice);
  return one ? [one] : [...HASH_ALGORITHMS];
}

export const fileHash: InstantTool = {
  async run(input, options) {
    const files = input.files ?? [];
    if (files.length === 0) return [];
    const algorithms = algorithmsFor(options.algorithm);
    const rows: string[][] = [];
    for (const file of files) {
      const bytes = await file.arrayBuffer();
      for (const algorithm of algorithms) rows.push([file.name, algorithm, await hashBytes(bytes, algorithm)]);
    }
    const out: InstantOutput[] = [];
    const expected = normalizeHash(String(options.expected ?? ''));
    if (expected) {
      const match = rows.find((r) => r[2] === expected);
      out.push(
        match
          ? { kind: 'message', tone: 'ok', text: `Match: the ${match[1]} of ${match[0]} is the expected hash.` }
          : { kind: 'message', tone: 'error', text: 'No match: none of the hashes equals the expected one.' },
      );
    }
    if (files.length === 1) {
      for (const [, algorithm, hash] of rows) out.push({ kind: 'text', label: algorithm as string, text: hash as string });
    } else {
      out.push({ kind: 'table', label: 'Checksums', columns: ['File', 'Algorithm', 'Hash'], rows, filename: 'checksums.csv' });
    }
    return out;
  },
};
