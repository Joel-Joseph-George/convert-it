/**
 * A small RFC 4180 CSV reader and writer that keeps every cell as the exact
 * text in the file (SheetJS turns "007" into 7 and dates into numbers, which a
 * cleaner must not do). Quoted cells may hold delimiters, quotes ("") and line
 * breaks.
 */

export const DELIMITERS = [',', ';', '\t', '|'] as const;
export type Delimiter = (typeof DELIMITERS)[number];

export const DELIMITER_NAMES: Record<Delimiter, string> = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' };

export function isDelimiter(value: unknown): value is Delimiter {
  return typeof value === 'string' && (DELIMITERS as readonly string[]).includes(value);
}

export function parseCsv(text: string, delimiter: Delimiter): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  while (i < n) {
    const c = text[i] as string;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      cell += c;
      i++;
      continue;
    }
    if (c === '"' && cell === '') {
      quoted = true;
      i++;
    } else if (c === delimiter) {
      row.push(cell);
      cell = '';
      i++;
    } else if (c === '\n' || c === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += c === '\r' && text[i + 1] === '\n' ? 2 : 1;
    } else {
      cell += c;
      i++;
    }
  }
  if (cell !== '' || row.length > 0 || quoted) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** The delimiter that splits the first lines into the most consistent number of columns. */
export function detectDelimiter(text: string): Delimiter {
  const sample = text.slice(0, 20000);
  let best: Delimiter = ',';
  let bestScore = -1;
  for (const d of DELIMITERS) {
    const rows = parseCsv(sample, d).slice(0, 20).filter((r) => r.length > 1 || r[0] !== '');
    if (rows.length === 0) continue;
    const counts = rows.map((r) => r.length);
    const first = counts[0] as number;
    if (first < 2) continue;
    const consistent = counts.filter((c) => c === first).length / counts.length;
    const score = consistent * 100 + Math.min(first, 50);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

function quoteCell(cell: string, delimiter: Delimiter): string {
  return cell.includes(delimiter) || /["\r\n]/.test(cell) || /^\s|\s$/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

export function toCsv(rows: string[][], delimiter: Delimiter, lineEnding = '\n'): string {
  return rows.map((r) => r.map((c) => quoteCell(c, delimiter)).join(delimiter)).join(lineEnding);
}

export interface CleanOptions {
  trim: boolean;
  removeEmptyRows: boolean;
  removeEmptyColumns: boolean;
  dedupe: boolean;
  /** The first row holds column names: it is never removed as a duplicate. */
  header: boolean;
  /** A column (name or 1-based number) to split into several. */
  splitColumn?: string;
  splitOn?: string;
  /** Columns (names or 1-based numbers, comma-separated) to join into one. */
  mergeColumns?: string;
  mergeWith?: string;
}

export interface CleanReport {
  rows: string[][];
  removedEmptyRows: number;
  removedEmptyColumns: number;
  removedDuplicates: number;
  trimmedCells: number;
}

/** A column by its header name (case-insensitive) or 1-based number. -1 if there is none. */
export function findColumn(ref: string, header: string[] | undefined, width: number): number {
  const r = ref.trim();
  if (!r) return -1;
  if (header) {
    const byName = header.findIndex((h) => h.trim().toLowerCase() === r.toLowerCase());
    if (byName !== -1) return byName;
  }
  if (/^\d+$/.test(r)) {
    const i = Number(r) - 1;
    return i >= 0 && i < width ? i : -1;
  }
  return -1;
}

export function cleanCsv(input: string[][], o: CleanOptions): CleanReport {
  let trimmedCells = 0;
  let rows = input.map((r) =>
    o.trim
      ? r.map((c) => {
          const t = c.trim();
          if (t !== c) trimmedCells++;
          return t;
        })
      : [...r],
  );
  // Ragged rows are padded so every row has the same columns. (A loop, not Math.max(...rows): spreading
  // a few hundred thousand rows as arguments overflows the stack.)
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  rows = rows.map((r) => (r.length < width ? [...r, ...Array<string>(width - r.length).fill('')] : r));

  const isEmpty = (c: string): boolean => c.trim() === '';
  let removedEmptyRows = 0;
  if (o.removeEmptyRows) {
    const before = rows.length;
    rows = rows.filter((r) => !r.every(isEmpty));
    removedEmptyRows = before - rows.length;
  }

  let removedEmptyColumns = 0;
  if (o.removeEmptyColumns && rows.length > 0) {
    const body = o.header ? rows.slice(1) : rows;
    const keep = Array.from({ length: width }, (_, j) => (o.header && !isEmpty(rows[0]?.[j] ?? '') && body.length === 0) || body.some((r) => !isEmpty(r[j] ?? '')));
    removedEmptyColumns = keep.filter((k) => !k).length;
    if (removedEmptyColumns > 0) rows = rows.map((r) => r.filter((_, j) => keep[j]));
  }

  let removedDuplicates = 0;
  if (o.dedupe) {
    const seen = new Set<string>();
    const before = rows.length;
    rows = rows.filter((r, i) => {
      if (o.header && i === 0) return true;
      const key = JSON.stringify(r);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    removedDuplicates = before - rows.length;
  }

  const header = o.header ? rows[0] : undefined;
  const currentWidth = rows[0]?.length ?? 0;

  if (o.mergeColumns?.trim()) {
    const refs = o.mergeColumns.split(',').map((r) => r.trim()).filter(Boolean);
    const idx = refs.map((r) => findColumn(r, header, currentWidth));
    const missing = refs.filter((_, k) => idx[k] === -1);
    if (missing.length) throw new Error(`No column called ${missing.map((m) => `"${m}"`).join(', ')} to merge.`);
    if (idx.length >= 2) {
      const sep = o.mergeWith ?? ' ';
      const first = Math.min(...idx);
      const drop = new Set(idx);
      rows = rows.map((r, i) => {
        const merged =
          o.header && i === 0 ? idx.map((j) => r[j] ?? '').join(' ') : idx.map((j) => r[j] ?? '').filter((c) => c !== '').join(sep);
        const outRow: string[] = [];
        r.forEach((c, j) => {
          if (j === first) outRow.push(merged);
          else if (!drop.has(j)) outRow.push(c);
        });
        return outRow;
      });
    }
  }

  if (o.splitColumn?.trim()) {
    const w = rows[0]?.length ?? 0;
    const col = findColumn(o.splitColumn, o.header ? rows[0] : undefined, w);
    if (col === -1) throw new Error(`No column called "${o.splitColumn.trim()}" to split.`);
    const sep = o.splitOn === undefined || o.splitOn === '' ? ' ' : o.splitOn;
    const body = o.header ? rows.slice(1) : rows;
    const pieces = body.map((r) => (r[col] ?? '').split(sep));
    const count = pieces.reduce((c, p) => Math.max(c, p.length), 1);
    const name = o.header ? (rows[0]?.[col] ?? `Column ${col + 1}`) : '';
    rows = rows.map((r, i) => {
      const isHeader = o.header && i === 0;
      const parts = isHeader
        ? Array.from({ length: count }, (_, k) => `${name} ${k + 1}`)
        : (() => {
            const p = pieces[o.header ? i - 1 : i] ?? [];
            return [...p, ...Array<string>(count - p.length).fill('')];
          })();
      return [...r.slice(0, col), ...parts, ...r.slice(col + 1)];
    });
  }

  return { rows, removedEmptyRows, removedEmptyColumns, removedDuplicates, trimmedCells };
}
