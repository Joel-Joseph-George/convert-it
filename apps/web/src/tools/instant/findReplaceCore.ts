/**
 * Find & replace logic. It has no DOM or worker code, so it runs both inside
 * the worker (findReplace.worker.ts) and in unit tests.
 */

export interface FindOptions {
  find: string;
  replace: string;
  useRegex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
}

export interface PreviewPart {
  value: string;
  added?: boolean;
  removed?: boolean;
}

export interface FindResult {
  count: number;
  result: string;
  /** The text with each match shown removed and its replacement added; plain after MAX_MARKED matches. */
  preview: PreviewPart[];
}

/** Matches marked in the preview; later ones still count and are still replaced. */
export const MAX_MARKED = 1000;

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/** The RegExp for these options. Throws a readable error if the pattern is invalid. */
export function buildPattern(o: Pick<FindOptions, 'find' | 'useRegex' | 'caseSensitive' | 'wholeWord'>): RegExp {
  let flags = o.caseSensitive ? 'g' : 'gi';
  let source: string;
  if (o.useRegex) {
    // m: ^ and $ match at each line, as in a text editor.
    flags += 'm';
    source = o.wholeWord ? `\\b(?:${o.find})\\b` : o.find;
  } else {
    // u: lets whole-word use Unicode letter classes, so "café" is one word.
    flags += 'u';
    const escaped = escapeRegExp(o.find);
    source = o.wholeWord ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])` : escaped;
  }
  try {
    return new RegExp(source, flags);
  } catch (err) {
    const msg = err instanceof Error ? err.message.replace(/^Invalid regular expression: /, '') : String(err);
    throw new Error(`Invalid regular expression: ${msg}`, { cause: err });
  }
}

/** Expand $1, $<name>, $& and $$ in a regex replacement for one match. */
function expand(template: string, match: string, groups: (string | undefined)[], named: Record<string, string | undefined> | undefined): string {
  return template.replace(/\$(\$|&|<([^>]*)>|(\d{1,2}))/g, (whole, token: string, name: string | undefined, num: string | undefined) => {
    if (token === '$') return '$';
    if (token === '&') return match;
    if (name !== undefined) return named && name in named ? (named[name] ?? '') : whole;
    if (num !== undefined) {
      const i = Number(num);
      if (i >= 1 && i <= groups.length) return groups[i - 1] ?? '';
      // "$12" with only one group: $1 followed by "2".
      if (num.length === 2) {
        const j = Number(num[0]);
        if (j >= 1 && j <= groups.length) return (groups[j - 1] ?? '') + num[1];
      }
    }
    return whole;
  });
}

export function findReplace(text: string, o: FindOptions): FindResult {
  if (!o.find) return { count: 0, result: text, preview: [{ value: text }] };
  const re = buildPattern(o);
  const preview: PreviewPart[] = [];
  let result = '';
  let last = 0;
  let count = 0;
  let plainFrom = -1;
  for (const m of text.matchAll(re)) {
    const index = m.index ?? 0;
    const groups = m.slice(1);
    const replacement = o.useRegex ? expand(o.replace, m[0], groups, m.groups) : o.replace;
    const before = text.slice(last, index);
    result += before + replacement;
    count++;
    if (count <= MAX_MARKED) {
      if (before) preview.push({ value: before });
      if (m[0]) preview.push({ value: m[0], removed: true });
      if (replacement) preview.push({ value: replacement, added: true });
    } else if (plainFrom === -1) {
      plainFrom = last;
    }
    last = index + m[0].length;
  }
  result += text.slice(last);
  if (plainFrom !== -1) preview.push({ value: text.slice(plainFrom) });
  else if (last < text.length) preview.push({ value: text.slice(last) });
  return { count, result, preview };
}
