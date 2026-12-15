/**
 * Patterns for emails, phone numbers, card numbers, URLs and numbers, shared
 * by the Text Redactor and Extract from Text. Each finder returns the matches
 * in order, with their positions, so the redactor can mask them in place.
 */

export type PatternKind = 'email' | 'phone' | 'card' | 'url' | 'ip' | 'number';

export interface Match {
  kind: PatternKind;
  start: number;
  end: number;
  value: string;
}

// Bounded repeats keep every pattern fast on long runs of letters or digits.
const EMAIL = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24}\b/g;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
const IP = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
/** 13 to 19 digits, optionally split by single spaces or dashes. */
const CARD = /\b\d(?:[ -]?\d){12,18}\b/g;
/** An optional +country code, then 7 to 15 digits with spaces, dots, dashes or brackets between, on one line. */
const PHONE = /(?:\+|\b)\d[\d \t().-]{5,20}\d\b/g;
/**
 * Integers and decimals, with thousands separators and an optional sign. A sign
 * counts only where a number starts ("-5", "x -5"); in "10-20" the dash is a range.
 */
const NUMBER = /(?<![\w.])[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\w])|(?<![\w.])[-+]?\d+(?:\.\d+)?(?![\w])/g;

/** Luhn check: real card numbers pass, most random digit runs don't. */
export function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

const digitsOf = (s: string): string => s.replace(/\D/g, '');

function all(re: RegExp, text: string, kind: PatternKind, keep: (value: string) => boolean = () => true): Match[] {
  const out: Match[] = [];
  for (const m of text.matchAll(re)) {
    const value = m[0];
    if (m.index !== undefined && keep(value)) out.push({ kind, start: m.index, end: m.index + value.length, value });
  }
  return out;
}

/** A URL ends before trailing punctuation that belongs to the sentence. */
const trimUrl = (m: Match): Match => {
  const value = m.value.replace(/[.,;:!?)\]}]+$/, '');
  return { ...m, value, end: m.start + value.length };
};

export function findAll(text: string, kind: PatternKind): Match[] {
  switch (kind) {
    case 'email':
      return all(EMAIL, text, 'email');
    case 'url':
      return all(URL_RE, text, 'url').map(trimUrl);
    case 'ip':
      return all(IP, text, 'ip');
    case 'card':
      return all(CARD, text, 'card', (v) => luhn(digitsOf(v)));
    case 'phone':
      return all(PHONE, text, 'phone', (v) => {
        const n = digitsOf(v).length;
        // Dates (2024-01-31, 31.01.2024) and plain long numbers are not phone numbers.
        const t = v.trim();
        const date = /^\d{4}[-./]\d{1,2}[-./]\d{1,2}$/.test(t) || /^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/.test(t);
        return n >= 7 && n <= 15 && !date && /[ \t().+-]/.test(v);
      });
    case 'number':
      return all(NUMBER, text, 'number');
  }
}

/**
 * Matches of several kinds, earliest first; where two overlap, the one
 * found for the earlier kind in `kinds` wins (pass cards before phones).
 */
export function findMany(text: string, kinds: readonly PatternKind[]): Match[] {
  const taken: Match[] = [];
  for (const kind of kinds) {
    for (const m of findAll(text, kind)) {
      if (!taken.some((t) => m.start < t.end && t.start < m.end)) taken.push(m);
    }
  }
  return taken.sort((a, b) => a.start - b.start);
}
