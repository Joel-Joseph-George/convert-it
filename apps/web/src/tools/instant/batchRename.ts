import { createZipArchive, dedupeZipNames } from '@/features/engines/zipUtil';
import type { InstantOptions, InstantTool } from './types';

/**
 * Batch Rename: a pattern with {name}, {n}, {ext}, {date} and {modified},
 * an optional find and replace, and a case change. The extension is kept
 * unless the pattern uses {ext}. Files come back in a ZIP, renamed.
 */

export interface RenameSettings {
  pattern: string;
  find?: string;
  replace?: string;
  caseChange?: 'keep' | 'lower' | 'upper' | 'title';
  start?: number;
  digits?: number;
  /** Today, for {date}; passed in so tests are stable. */
  today?: Date;
}

const iso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Characters Windows, macOS or ZIP readers refuse in a file name, and control characters. */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_').replace(/^\s+|[\s.]+$/g, '');
  // One leading dot is a hidden file (.env); more could read as a parent folder.
  return cleaned.replace(/^\.{2,}/, '').slice(0, 200) || 'file';
}

function splitName(name: string): [string, string] {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [name, ''];
}

function changeCase(s: string, how: RenameSettings['caseChange']): string {
  if (how === 'lower') return s.toLowerCase();
  if (how === 'upper') return s.toUpperCase();
  if (how === 'title') return s.toLowerCase().replace(/(^|[\s_-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
  return s;
}

/** New names for the files, in order, made unique. */
export function renameAll(files: readonly { name: string; lastModified: number }[], s: RenameSettings): string[] {
  const start = Number.isFinite(s.start) ? Math.trunc(s.start ?? 1) : 1;
  const digits = Math.min(8, Math.max(1, Math.trunc(s.digits ?? 1) || 1));
  const today = iso(s.today ?? new Date());
  const pattern = s.pattern.trim() || '{name}';
  const names = files.map((f, i) => {
    const [base, ext] = splitName(f.name);
    let found = base;
    if (s.find) found = found.split(s.find).join(s.replace ?? '');
    let out = pattern.replace(/\{(name|n|ext|date|modified)\}/g, (_, token: string) => {
      switch (token) {
        case 'name':
          return found;
        case 'n':
          return String(start + i).padStart(digits, '0');
        case 'ext':
          return ext;
        case 'date':
          return today;
        default:
          return iso(new Date(f.lastModified));
      }
    });
    out = changeCase(out, s.caseChange);
    if (!pattern.includes('{ext}') && ext) out = `${out}.${s.caseChange === 'upper' ? ext.toUpperCase() : s.caseChange === 'lower' ? ext.toLowerCase() : ext}`;
    return safeFileName(out);
  });
  return dedupeZipNames(names);
}

export function settingsFrom(o: InstantOptions): RenameSettings {
  const c = String(o.caseChange ?? 'keep');
  return {
    pattern: String(o.pattern ?? '{name}'),
    find: String(o.find ?? ''),
    replace: String(o.replace ?? ''),
    caseChange: c === 'lower' || c === 'upper' || c === 'title' ? c : 'keep',
    start: Number(o.start ?? 1),
    digits: Number(o.digits ?? 1),
  };
}

export const batchRename: InstantTool = {
  async run(input, options) {
    const files = input.files ?? [];
    if (!files.length) return [];
    const names = renameAll(files, settingsFrom(options));
    const blob = await createZipArchive(files.map((f, i) => ({ name: names[i] ?? f.name, data: f as Blob })));
    return [
      {
        kind: 'file',
        label: 'Renamed files',
        blob,
        filename: 'renamed-files.zip',
        detail: `${files.length} ${files.length === 1 ? 'file' : 'files'} in a ZIP`,
      },
      {
        kind: 'table',
        label: 'New names',
        columns: ['Before', 'After'],
        rows: files.map((f, i) => [f.name, names[i] ?? f.name]),
      },
    ];
  },
};
