import { baseName, type InstantTool } from './types';

export interface CleanSettings {
  trimLines?: boolean;
  removeEmpty?: boolean;
  collapseSpaces?: boolean;
  dedupe?: boolean;
  sort?: 'none' | 'asc' | 'desc';
  lineEndings?: 'keep' | 'lf' | 'crlf' | 'cr';
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** The line break the text mostly uses, so "keep" keeps it. */
export function detectLineEnding(text: string): '\n' | '\r\n' | '\r' {
  const crlf = (text.match(/\r\n/g) ?? []).length;
  const lf = (text.match(/(?<!\r)\n/g) ?? []).length;
  const cr = (text.match(/\r(?!\n)/g) ?? []).length;
  if (crlf >= lf && crlf >= cr && crlf > 0) return '\r\n';
  if (cr > lf) return '\r';
  return '\n';
}

export function countLines(text: string): number {
  if (!text) return 0;
  return text.split(/\r\n|\r|\n/).length;
}

export function cleanText(text: string, s: CleanSettings): string {
  const eol =
    s.lineEndings === 'lf' ? '\n' : s.lineEndings === 'crlf' ? '\r\n' : s.lineEndings === 'cr' ? '\r' : detectLineEnding(text);
  let lines = text.split(/\r\n|\r|\n/);
  if (s.collapseSpaces) lines = lines.map((l) => l.replace(/[ \t\u00a0]{2,}/g, ' '));
  if (s.trimLines) lines = lines.map((l) => l.trim());
  if (s.removeEmpty) lines = lines.filter((l) => l.trim() !== '');
  if (s.dedupe) {
    const seen = new Set<string>();
    lines = lines.filter((l) => {
      if (seen.has(l)) return false;
      seen.add(l);
      return true;
    });
  }
  if (s.sort === 'asc') lines = [...lines].sort(collator.compare);
  else if (s.sort === 'desc') lines = [...lines].sort((a, b) => collator.compare(b, a));
  return lines.join(eol);
}

const number = new Intl.NumberFormat();

export const textCleaner: InstantTool = {
  run(input, options) {
    if (!input.text) return [];
    const cleaned = cleanText(input.text, {
      trimLines: options.trimLines === true,
      removeEmpty: options.removeEmpty === true,
      collapseSpaces: options.collapseSpaces === true,
      dedupe: options.dedupe === true,
      sort: options.sort === 'asc' || options.sort === 'desc' ? options.sort : 'none',
      lineEndings: (['lf', 'crlf', 'cr'] as const).find((e) => e === options.lineEndings) ?? 'keep',
    });
    const before = countLines(input.text);
    const after = countLines(cleaned);
    return [
      {
        kind: 'stats',
        items: [
          { label: 'Lines before', value: number.format(before) },
          { label: 'Lines after', value: number.format(after) },
          { label: 'Lines removed', value: number.format(Math.max(0, before - after)) },
          { label: 'Characters', value: number.format(cleaned.length) },
        ],
      },
      { kind: 'text', label: 'Cleaned text', text: cleaned, filename: `${baseName(input, 'text')}-clean.txt`, mime: 'text/plain' },
    ];
  },
};
