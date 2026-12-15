import { findAll, type PatternKind } from './textPatterns';
import { baseName, type InstantOutput, type InstantTool } from './types';

const KINDS: Record<string, { kind: PatternKind; label: string; file: string }> = {
  email: { kind: 'email', label: 'Emails', file: 'emails' },
  url: { kind: 'url', label: 'Links', file: 'links' },
  phone: { kind: 'phone', label: 'Phone numbers', file: 'phone-numbers' },
  number: { kind: 'number', label: 'Numbers', file: 'numbers' },
  ip: { kind: 'ip', label: 'IP addresses', file: 'ip-addresses' },
};

/** The found values, in order; with `unique`, each once (emails compared without case). */
export function extract(text: string, what: string, unique: boolean): string[] {
  const spec = KINDS[what] ?? KINDS.email;
  if (!spec) return [];
  const values = findAll(text, spec.kind).map((m) => m.value);
  if (!unique) return values;
  const seen = new Set<string>();
  return values.filter((v) => {
    const key = spec.kind === 'email' ? v.toLowerCase() : v;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** "1,234.5" → 1234.5 */
export const toNumber = (s: string): number => Number(s.replace(/,/g, ''));

const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 });

export const textExtract: InstantTool = {
  run(input, options) {
    if (!input.text) return [];
    const what = String(options.what ?? 'email');
    const spec = KINDS[what] ?? { label: 'Emails', file: 'emails' };
    const values = extract(input.text, what, options.unique !== false);
    if (!values.length) return [{ kind: 'message', tone: 'info', text: `No ${spec.label.toLowerCase()} found.` }];
    const out: InstantOutput[] = [{ kind: 'message', tone: 'ok', text: `${values.length.toLocaleString()} found.` }];
    const nums = what === 'number' ? values.map(toNumber).filter(Number.isFinite) : [];
    if (nums.length) {
      const sum = nums.reduce((a, b) => a + b, 0);
      out.push({
        kind: 'stats',
        items: [
          { label: 'Count', value: fmt.format(nums.length) },
          { label: 'Sum', value: fmt.format(sum) },
          { label: 'Average', value: fmt.format(sum / nums.length) },
          { label: 'Smallest', value: fmt.format(nums.reduce((a, b) => Math.min(a, b), Infinity)) },
          { label: 'Largest', value: fmt.format(nums.reduce((a, b) => Math.max(a, b), -Infinity)) },
        ],
      });
    }
    out.push({ kind: 'text', label: spec.label, text: values.join('\n'), filename: `${baseName(input, 'text')}-${spec.file}.txt` });
    return out;
  },
};
