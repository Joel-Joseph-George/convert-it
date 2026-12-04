import { diffArrays, diffChars, diffWords, diffWordsWithSpace } from 'diff';
import type { InstantOutput, InstantTool } from './types';

export type DiffPart = { value: string; added?: boolean; removed?: boolean };
export type DiffMode = 'lines' | 'words' | 'chars';

export interface DiffSettings {
  mode: DiffMode;
  ignoreCase: boolean;
  ignoreWhitespace: boolean;
}

const collapse = (t: string): string => t.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();

/** Lines with their line breaks kept, so joined parts rebuild the text. */
function splitLines(text: string): string[] {
  return text ? text.split(/(?<=\n)/) : [];
}

/** diffLines has no ignoreCase, so lines are compared as arrays with our own comparator. */
function diffByLines(before: string, after: string, s: DiffSettings): DiffPart[] {
  const key = (line: string): string => {
    let k = line.replace(/\r?\n$/, '');
    if (s.ignoreWhitespace) k = k.trim();
    if (s.ignoreCase) k = k.toLocaleLowerCase();
    return k;
  };
  const parts = diffArrays(splitLines(before), splitLines(after), { comparator: (a, b) => key(a) === key(b) });
  return parts.map((p, i) => {
    const value = p.value.join('');
    // A last line without a line break would run into the next part on screen.
    const gap = i < parts.length - 1 && !value.endsWith('\n') ? '\n' : '';
    return { value: value + gap, added: p.added, removed: p.removed };
  });
}

export function compareTexts(before: string, after: string, s: DiffSettings): DiffPart[] {
  const parts =
    s.mode === 'lines'
      ? diffByLines(before, after, s)
      : s.mode === 'words'
        ? s.ignoreWhitespace
          ? diffWords(before, after, { ignoreCase: s.ignoreCase })
          : diffWordsWithSpace(before, after, { ignoreCase: s.ignoreCase })
        : s.ignoreWhitespace
          ? diffChars(collapse(before), collapse(after), { ignoreCase: s.ignoreCase })
          : diffChars(before, after, { ignoreCase: s.ignoreCase });
  return parts.map((p) => ({ value: p.value, ...(p.added ? { added: true } : {}), ...(p.removed ? { removed: true } : {}) }));
}

/** How many lines, words or characters were added and removed. */
export function countChanges(parts: DiffPart[], mode: DiffMode): { added: number; removed: number } {
  const size = (value: string): number => {
    if (mode === 'lines') return value.split('\n').filter((l, i, all) => l !== '' || i < all.length - 1).length;
    if (mode === 'words') return value.split(/\s+/).filter(Boolean).length;
    return Array.from(value).length;
  };
  let added = 0;
  let removed = 0;
  for (const p of parts) {
    if (p.added) added += size(p.value);
    else if (p.removed) removed += size(p.value);
  }
  return { added, removed };
}

const UNIT: Record<DiffMode, string> = { lines: 'Lines', words: 'Words', chars: 'Characters' };

export const textDiff: InstantTool = {
  run(input, options) {
    const before = input.text;
    const after = input.text2 ?? '';
    if (!before && !after) return [];
    const mode: DiffMode = options.mode === 'words' || options.mode === 'chars' ? options.mode : 'lines';
    const parts = compareTexts(before, after, {
      mode,
      ignoreCase: options.ignoreCase === true,
      ignoreWhitespace: options.ignoreWhitespace === true,
    });
    const { added, removed } = countChanges(parts, mode);
    const out: InstantOutput[] = [];
    if (added === 0 && removed === 0) {
      out.push({ kind: 'message', tone: 'ok', text: 'No differences: the texts match.' });
      return out;
    }
    out.push({
      kind: 'stats',
      items: [
        { label: `${UNIT[mode]} added`, value: String(added) },
        { label: `${UNIT[mode]} removed`, value: String(removed) },
      ],
    });
    out.push({ kind: 'diff', label: 'Differences', parts });
    return out;
  },
};
