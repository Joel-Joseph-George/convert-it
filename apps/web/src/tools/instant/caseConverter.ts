import { baseName, type InstantTool } from './types';

/** Words that stay lowercase inside a title (unless first or last). */
const SMALL_WORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'if', 'in', 'into', 'nor', 'of', 'on', 'or',
  'over', 'per', 'so', 'than', 'the', 'to', 'up', 'via', 'vs', 'with', 'yet',
]);

const upperFirst = (w: string): string => w.charAt(0).toLocaleUpperCase() + w.slice(1);

/** Split an identifier or phrase into lowercase words: "parseHTTPResponse_v2" → parse http response v2. */
export function splitWords(line: string): string[] {
  return line
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => w.toLocaleLowerCase());
}

export function titleCase(text: string): string {
  return text.replace(/[^\n]+/g, (line) => {
    const words = line.split(/(\s+)/);
    const last = words.length - 1;
    return words
      .map((w, i) => {
        if (/^\s+$/.test(w) || !w) return w;
        const lower = w.toLocaleLowerCase();
        // Leave all-caps words (acronyms like NASA) and words with inner capitals (iPhone) alone.
        if (w.length > 1 && (w === w.toLocaleUpperCase() && /\p{L}/u.test(w))) return w;
        if (/\p{Ll}\p{Lu}/u.test(w)) return w;
        if (i !== 0 && i !== last && SMALL_WORDS.has(lower)) return lower;
        return lower.replace(/\p{L}/u, (c) => c.toLocaleUpperCase());
      })
      .join('');
  });
}

export function sentenceCase(text: string): string {
  const lower = text.toLocaleLowerCase();
  // Capitalize the first letter of the text and of each sentence, plus a lone "i".
  return lower
    .replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (_, gap: string, c: string) => gap + c.toLocaleUpperCase())
    .replace(/\bi\b/g, 'I');
}

/** Apply an identifier case to each line separately, so a list of names stays a list. */
function perLine(text: string, join: (words: string[]) => string): string {
  return text
    .split('\n')
    .map((line) => {
      const words = splitWords(line);
      return words.length ? join(words) : line.trim();
    })
    .join('\n');
}

export const camelCase = (t: string): string => perLine(t, (w) => w[0] + w.slice(1).map(upperFirst).join(''));
export const pascalCase = (t: string): string => perLine(t, (w) => w.map(upperFirst).join(''));
export const snakeCase = (t: string): string => perLine(t, (w) => w.join('_'));
export const kebabCase = (t: string): string => perLine(t, (w) => w.join('-'));
export const constantCase = (t: string): string => perLine(t, (w) => w.join('_').toLocaleUpperCase());

const CASES: { label: string; slug: string; convert: (t: string) => string }[] = [
  { label: 'UPPER CASE', slug: 'upper', convert: (t) => t.toLocaleUpperCase() },
  { label: 'lower case', slug: 'lower', convert: (t) => t.toLocaleLowerCase() },
  { label: 'Title Case', slug: 'title', convert: titleCase },
  { label: 'Sentence case', slug: 'sentence', convert: sentenceCase },
  { label: 'camelCase', slug: 'camel', convert: camelCase },
  { label: 'PascalCase', slug: 'pascal', convert: pascalCase },
  { label: 'snake_case', slug: 'snake', convert: snakeCase },
  { label: 'kebab-case', slug: 'kebab', convert: kebabCase },
  { label: 'CONSTANT_CASE', slug: 'constant', convert: constantCase },
];

export const caseConverter: InstantTool = {
  run(input) {
    if (!input.text.trim()) return [];
    const base = baseName(input, 'text');
    return CASES.map((c) => ({
      kind: 'text' as const,
      label: c.label,
      text: c.convert(input.text),
      filename: `${base}-${c.slug}.txt`,
      mime: 'text/plain',
    }));
  },
};
