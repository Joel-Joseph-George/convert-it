import { findMany, type Match, type PatternKind } from './textPatterns';
import { baseName, type InstantOptions, type InstantTool } from './types';

export type MaskStyle = 'block' | 'label' | 'partial';

const LABELS: Record<PatternKind, string> = {
  email: 'EMAIL',
  phone: 'PHONE',
  card: 'CARD',
  url: 'URL',
  ip: 'IP',
  number: 'NUMBER',
};
const NAMES: Record<PatternKind, [string, string]> = {
  email: ['email', 'emails'],
  phone: ['phone number', 'phone numbers'],
  card: ['card number', 'card numbers'],
  url: ['link', 'links'],
  ip: ['IP address', 'IP addresses'],
  number: ['number', 'numbers'],
};

const block = (s: string): string => s.replace(/[^\s]/g, '█');

/** The replacement for one match. "partial" keeps the last 4 digits of cards and phones and the domain of emails. */
export function mask(m: Pick<Match, 'kind' | 'value'>, style: MaskStyle): string {
  if (style === 'label') return `[${LABELS[m.kind]}]`;
  if (style === 'partial') {
    if (m.kind === 'email') {
      const at = m.value.indexOf('@');
      return `${m.value[0] ?? ''}${'*'.repeat(Math.max(1, at - 1))}${m.value.slice(at)}`;
    }
    if (m.kind === 'card' || m.kind === 'phone') {
      let keep = 4;
      // Mask digits from the left, leaving the last four and every separator.
      const chars = [...m.value];
      for (let i = chars.length - 1; i >= 0; i--) {
        if (/\d/.test(chars[i] ?? '')) {
          if (keep > 0) keep--;
          else chars[i] = '•';
        }
      }
      return chars.join('');
    }
  }
  return block(m.value);
}

/** Escape a word for a RegExp; whole words, any case. */
const wordPattern = (words: string[]): RegExp | null => {
  const list = words.map((w) => w.trim()).filter(Boolean).slice(0, 200);
  if (!list.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
};

export function redact(text: string, o: InstantOptions): { text: string; counts: Map<string, number> } {
  // Cards before phones: a card number would otherwise also look like a long phone number.
  const kinds = (['email', 'card', 'phone', 'url', 'ip'] as const).filter((k) => o[k] !== false);
  const found: (Match | { kind: 'word'; start: number; end: number; value: string })[] = [...findMany(text, kinds)];
  const words = wordPattern(String(o.words ?? '').split(','));
  if (words) {
    for (const m of text.matchAll(words)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (!found.some((f) => start < f.end && f.start < end)) found.push({ kind: 'word', start, end, value: m[0] });
    }
    found.sort((a, b) => a.start - b.start);
  }
  const style: MaskStyle = o.style === 'label' || o.style === 'partial' ? o.style : 'block';
  const counts = new Map<string, number>();
  let out = '';
  let last = 0;
  for (const f of found) {
    out += text.slice(last, f.start);
    out += f.kind === 'word' ? (style === 'label' ? '[REDACTED]' : block(f.value)) : mask(f, style);
    last = f.end;
    const name = f.kind === 'word' ? 'word' : f.kind;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return { text: out + text.slice(last), counts };
}

export const textRedactor: InstantTool = {
  run(input, options) {
    if (!input.text) return [];
    const { text, counts } = redact(input.text, options);
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    const parts = [...counts].map(([k, n]) => {
      const [one, many] = k === 'word' ? ['word', 'words'] : NAMES[k as PatternKind];
      return `${n} ${n === 1 ? one : many}`;
    });
    return [
      total
        ? { kind: 'message', tone: 'ok', text: `Hidden: ${parts.join(', ')}.` }
        : { kind: 'message', tone: 'info', text: 'Nothing to hide was found. Check the options, or add words to hide.' },
      { kind: 'text', label: 'Redacted text', text, filename: `${baseName(input, 'text')}-redacted.txt` },
    ];
  },
};
