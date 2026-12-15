import { parseJson } from './jsonFormatter';
import type { InstantOutput, InstantTool } from './types';

export type ChangeKind = 'added' | 'removed' | 'changed';

export interface JsonChange {
  kind: ChangeKind;
  /** JSONPath-style location, e.g. $.users[2].name */
  path: string;
  before?: unknown;
  after?: unknown;
}

export interface JsonDiffOptions {
  /** Treat arrays as unordered sets of values (by their JSON text). */
  ignoreArrayOrder?: boolean;
}

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const keyPath = (base: string, key: string): string => (IDENT.test(key) ? `${base}.${key}` : `${base}[${JSON.stringify(key)}]`);

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/** Stable JSON text with object keys sorted, so key order never counts as a change. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (isObject(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

/** Every added, removed and changed value between two parsed JSON documents. */
export function diffJson(before: unknown, after: unknown, options: JsonDiffOptions = {}, path = '$', out: JsonChange[] = []): JsonChange[] {
  if (isObject(before) && isObject(after)) {
    for (const key of Object.keys(before)) {
      if (!Object.prototype.hasOwnProperty.call(after, key)) out.push({ kind: 'removed', path: keyPath(path, key), before: before[key] });
      else diffJson(before[key], after[key], options, keyPath(path, key), out);
    }
    for (const key of Object.keys(after)) {
      if (!Object.prototype.hasOwnProperty.call(before, key)) out.push({ kind: 'added', path: keyPath(path, key), after: after[key] });
    }
    return out;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    if (options.ignoreArrayOrder) {
      // Multiset difference by canonical text.
      const left = new Map<string, unknown[]>();
      for (const v of before) {
        const k = canonical(v);
        left.set(k, [...(left.get(k) ?? []), v]);
      }
      const added: unknown[] = [];
      for (const v of after) {
        const list = left.get(canonical(v));
        if (list && list.length) list.pop();
        else added.push(v);
      }
      for (const list of left.values()) for (const v of list) out.push({ kind: 'removed', path: `${path}[]`, before: v });
      for (const v of added) out.push({ kind: 'added', path: `${path}[]`, after: v });
      return out;
    }
    const shared = Math.min(before.length, after.length);
    for (let i = 0; i < shared; i++) diffJson(before[i], after[i], options, `${path}[${i}]`, out);
    for (let i = shared; i < before.length; i++) out.push({ kind: 'removed', path: `${path}[${i}]`, before: before[i] });
    for (let i = shared; i < after.length; i++) out.push({ kind: 'added', path: `${path}[${i}]`, after: after[i] });
    return out;
  }
  if (canonical(before) !== canonical(after) || typeOf(before) !== typeOf(after)) out.push({ kind: 'changed', path, before, after });
  return out;
}

/** Short one-line text of a value for the table. */
export function preview(v: unknown, max = 120): string {
  if (v === undefined) return '';
  const s = JSON.stringify(v) ?? String(v);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const LABEL: Record<ChangeKind, string> = { added: 'Added', removed: 'Removed', changed: 'Changed' };

export const jsonDiff: InstantTool = {
  run(input, options) {
    const a = input.text;
    const b = input.text2 ?? '';
    if (!a.trim() || !b.trim()) return a.trim() || b.trim() ? [{ kind: 'message', tone: 'info', text: 'Paste JSON in both boxes to compare them.' }] : [];
    const left = parseJson(a);
    if (!left.ok) return [{ kind: 'message', tone: 'error', text: `Original: invalid JSON at line ${left.error.line}, column ${left.error.column}: ${left.error.message}` }];
    const right = parseJson(b);
    if (!right.ok) return [{ kind: 'message', tone: 'error', text: `Changed: invalid JSON at line ${right.error.line}, column ${right.error.column}: ${right.error.message}` }];
    const changes = diffJson(left.value, right.value, { ignoreArrayOrder: options.ignoreArrayOrder === true });
    if (changes.length === 0) return [{ kind: 'message', tone: 'ok', text: 'No differences: both documents hold the same data (key order and spacing are ignored).' }];
    const count = (k: ChangeKind): number => changes.filter((c) => c.kind === k).length;
    const out: InstantOutput[] = [
      {
        kind: 'stats',
        items: [
          { label: 'Added', value: String(count('added')) },
          { label: 'Removed', value: String(count('removed')) },
          { label: 'Changed', value: String(count('changed')) },
        ],
      },
      {
        kind: 'table',
        label: 'Differences',
        columns: ['Change', 'Path', 'Before', 'After'],
        rows: changes.map((c) => [LABEL[c.kind], c.path, preview(c.before), preview(c.after)]),
        filename: 'json-diff.csv',
      },
      {
        kind: 'text',
        label: 'Report (JSON)',
        text: JSON.stringify(changes, null, 2),
        filename: 'json-diff.json',
        mime: 'application/json',
      },
    ];
    return out;
  },
};
