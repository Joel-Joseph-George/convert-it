import * as XLSX from 'xlsx';
import { createZipArchive } from '@/features/engines/zipUtil';
import { formatBytes, type InstantTool } from './types';

export type MergeMode = 'stack' | 'workbook' | 'split';
export type SheetFormat = 'xlsx' | 'csv';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface SourceSheet {
  /** File name without its extension. */
  file: string;
  sheet: string;
  ws: XLSX.WorkSheet;
}

function stem(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Excel sheet names: at most 31 characters, none of []:*?/\, unique (case-insensitive). */
export function safeSheetName(name: string, taken: Set<string>): string {
  const base = (name.replace(/[[\]:*?/\\]/g, '_').replace(/^'+|'+$/g, '').trim() || 'Sheet').slice(0, 31);
  let candidate = base;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
    const suffix = ` (${n})`;
    candidate = base.slice(0, 31 - suffix.length) + suffix;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

/** Every sheet of every file, in order. CSV and TSV files have one sheet. */
export async function readSheets(files: File[]): Promise<SourceSheet[]> {
  const sheets: SourceSheet[] = [];
  for (const file of files) {
    let wb: XLSX.WorkBook;
    try {
      // cellDates keeps dates as dates when rows are copied into a new sheet.
      wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true, dense: true });
    } catch {
      throw new Error(`"${file.name}" could not be read as a spreadsheet.`);
    }
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      if (ws) sheets.push({ file: stem(file.name), sheet: name, ws });
    }
  }
  return sheets;
}

type Row = unknown[];

/**
 * All sheets stacked into one table. With headers, columns are matched by
 * name (a column missing from one file is left empty there); without, rows are
 * stacked as they are.
 */
export function stackSheets(sheets: SourceSheet[], header: boolean, addSource: boolean): Row[] {
  const tables = sheets.map((s) => ({
    source: sheets.filter((o) => o.file === s.file).length > 1 ? `${s.file} / ${s.sheet}` : s.file,
    rows: XLSX.utils.sheet_to_json<Row>(s.ws, { header: 1, raw: true, defval: null, blankrows: false }),
  }));
  if (!header) {
    return tables.flatMap((t) => t.rows.map((r) => (addSource ? [t.source, ...r] : r)));
  }
  // Each sheet's header names, made unique within that sheet: a blank header becomes "Column 3" and a
  // repeated one "Name (2)", so two columns never collapse into one and lose data.
  const headsOf = (row: Row): string[] => {
    const seen = new Map<string, number>();
    return row.map((h, i) => {
      const name = String(h ?? '').trim() || `Column ${i + 1}`;
      const n = (seen.get(name.toLowerCase()) ?? 0) + 1;
      seen.set(name.toLowerCase(), n);
      return n === 1 ? name : `${name} (${n})`;
    });
  };
  const heads = tables.map((t) => headsOf(t.rows[0] ?? []));
  const columns: string[] = [];
  for (const head of heads) {
    for (const k of head) {
      if (!columns.some((c) => c.toLowerCase() === k.toLowerCase())) columns.push(k);
    }
  }
  const out: Row[] = [addSource ? ['Source', ...columns] : [...columns]];
  for (const [n, t] of tables.entries()) {
    const head = heads[n] ?? [];
    const index = columns.map((c) => head.findIndex((h) => h.toLowerCase() === c.toLowerCase()));
    for (const r of t.rows.slice(1)) {
      const mapped = index.map((i) => (i === -1 ? null : (r[i] ?? null)));
      out.push(addSource ? [t.source, ...mapped] : mapped);
    }
  }
  return out;
}

function workbookBytes(wb: XLSX.WorkBook): Uint8Array {
  return new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellDates: true }) as ArrayBuffer);
}

function sheetFile(ws: XLSX.WorkSheet, name: string, format: SheetFormat): { data: Uint8Array | string; mime: string } {
  if (format === 'csv') return { data: XLSX.utils.sheet_to_csv(ws, { blankrows: false }), mime: 'text/csv' };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName(name, new Set()));
  return { data: workbookBytes(wb), mime: XLSX_MIME };
}

export const sheetMerge: InstantTool = {
  async run(input, options) {
    const files = input.files ?? [];
    if (files.length === 0) return [];
    const mode: MergeMode = options.mode === 'workbook' || options.mode === 'split' ? options.mode : 'stack';
    const format: SheetFormat = (mode === 'split' ? options.splitFormat : options.format) === 'csv' ? 'csv' : 'xlsx';
    let sheets: SourceSheet[];
    try {
      sheets = await readSheets(files);
    } catch (err) {
      return [{ kind: 'message', tone: 'error', text: err instanceof Error ? err.message : String(err) }];
    }
    if (sheets.length === 0) return [{ kind: 'message', tone: 'error', text: 'No sheets found in these files.' }];

    if (mode === 'split') {
      const multiFile = new Set(sheets.map((s) => s.file)).size > 1;
      const used = new Set<string>();
      const entries = sheets.map((s) => {
        const { data } = sheetFile(s.ws, s.sheet, format);
        const stemName = `${multiFile || s.sheet === 'Sheet1' ? `${s.file} - ` : ''}${s.sheet}`.replace(/[/\\:*?"<>|]/g, '_');
        // Two inputs can map to one name (data.csv and data.xlsx, or sheets "Q1/Q2" and "Q1_Q2"): number the repeats.
        let name = `${stemName}.${format}`;
        for (let k = 2; used.has(name.toLowerCase()); k++) name = `${stemName} (${k}).${format}`;
        used.add(name.toLowerCase());
        return { name, data };
      });
      const blob = await createZipArchive(entries);
      return [
        { kind: 'message', tone: 'ok', text: `${sheets.length} ${sheets.length === 1 ? 'sheet' : 'sheets'} saved as separate ${format.toUpperCase()} files.` },
        { kind: 'file', label: 'ZIP archive', blob, filename: files.length === 1 ? `${stem(files[0]?.name ?? 'sheets')}-sheets.zip` : 'sheets.zip', detail: `${sheets.length} files` },
        { kind: 'table', label: 'Sheets', columns: ['File', 'Sheet', 'Rows'], rows: sheets.map((s) => [s.file, s.sheet, String(rowCount(s.ws))]) },
      ];
    }

    if (mode === 'workbook') {
      const wb = XLSX.utils.book_new();
      const taken = new Set<string>();
      const multiSheetFiles = new Set(sheets.filter((s, _, all) => all.filter((o) => o.file === s.file).length > 1).map((s) => s.file));
      const names = sheets.map((s) => {
        const name = safeSheetName(multiSheetFiles.has(s.file) ? `${s.file} - ${s.sheet}` : s.file, taken);
        XLSX.utils.book_append_sheet(wb, s.ws, name);
        return name;
      });
      const blob = new Blob([workbookBytes(wb) as BlobPart], { type: XLSX_MIME });
      return [
        { kind: 'file', label: 'Workbook', blob, filename: 'merged.xlsx', detail: `${names.length} sheets, ${formatBytes(blob.size)}` },
        { kind: 'table', label: 'Sheets in the workbook', columns: ['Sheet', 'From', 'Rows'], rows: sheets.map((s, i) => [names[i] ?? '', `${s.file} / ${s.sheet}`, String(rowCount(s.ws))]) },
      ];
    }

    const header = options.header !== false;
    const rows = stackSheets(sheets, header, options.addSource === true);
    const ws = XLSX.utils.aoa_to_sheet(rows, { cellDates: true });
    const { data, mime } = sheetFile(ws, 'Merged', format);
    const blob = new Blob([data as BlobPart], { type: mime });
    const dataRows = rows.length - (header ? 1 : 0);
    const preview = rows.slice(0, 51).map((r) => r.map(cellText));
    const columns = header ? (preview[0] ?? []).map((c, i) => c || `Column ${i + 1}`) : Array.from({ length: Math.max(0, ...preview.map((r) => r.length)) }, (_, i) => `Column ${i + 1}`);
    return [
      { kind: 'file', label: format === 'csv' ? 'CSV' : 'Workbook', blob, filename: `merged.${format}`, detail: `${dataRows} rows from ${sheets.length} ${sheets.length === 1 ? 'sheet' : 'sheets'}` },
      { kind: 'table', label: dataRows > 50 ? 'Preview (first 50 rows)' : 'Preview', columns, rows: (header ? preview.slice(1) : preview).slice(0, 50) },
    ];
  },
};

function rowCount(ws: XLSX.WorkSheet): number {
  return XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false }).length;
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().replace(/T00:00:00\.000Z$/, '');
  return String(v);
}
