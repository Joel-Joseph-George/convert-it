/** Pure helpers for the CSV / Excel viewer: sorting, filtering and column stats. */

export type Cell = string | number | boolean | null;

export interface TableData {
  headers: string[];
  rows: Cell[][];
}

/** First row as headers (blank ones named "Column N"), the rest as rows padded to the same width. */
export function toTable(raw: Cell[][]): TableData {
  const width = raw.reduce((w, r) => Math.max(w, r.length), 0);
  const first = raw[0] ?? [];
  const seen = new Map<string, number>();
  const headers = Array.from({ length: width }, (_, i) => {
    const h = String(first[i] ?? '').trim() || `Column ${i + 1}`;
    const n = seen.get(h) ?? 0;
    seen.set(h, n + 1);
    return n ? `${h} (${n + 1})` : h;
  });
  const rows = raw.slice(1).map((r) => (r.length === width ? r : [...r, ...Array<Cell>(width - r.length).fill(null)]));
  // Drop trailing rows that are entirely empty.
  let end = rows.length;
  while (end > 0 && (rows[end - 1] as Cell[]).every(isEmpty)) end--;
  return { headers, rows: rows.slice(0, end) };
}

export function isEmpty(cell: Cell): boolean {
  return cell === null || (typeof cell === 'string' && cell.trim() === '');
}

/** A number from a cell: numbers, and strings like "1,234.5" or " 42 ". */
export function toNumber(cell: Cell): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
  if (typeof cell !== 'string') return null;
  const s = cell.trim().replace(/,(?=\d{3}(\D|$))/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return null;
  return Number(s);
}

export function cellText(cell: Cell): string {
  return cell === null ? '' : String(cell);
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Row indices sorted by one column. Numbers sort numerically; empty cells always go last. */
export function sortIndices(rows: Cell[][], indices: number[], column: number, direction: 'asc' | 'desc'): number[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...indices].sort((ia, ib) => {
    const a = rows[ia]?.[column] ?? null;
    const b = rows[ib]?.[column] ?? null;
    const ea = isEmpty(a);
    const eb = isEmpty(b);
    if (ea || eb) return ea === eb ? ia - ib : ea ? 1 : -1;
    const na = toNumber(a);
    const nb = toNumber(b);
    let c: number;
    if (na !== null && nb !== null) c = na - nb;
    else if (na !== null) c = -1;
    else if (nb !== null) c = 1;
    else c = collator.compare(cellText(a), cellText(b));
    return c === 0 ? ia - ib : c * sign;
  });
}

/** Indices of rows where any cell contains the query (case-insensitive). */
export function filterIndices(rows: Cell[][], query: string): number[] {
  const q = query.trim().toLocaleLowerCase();
  const all = rows.map((_, i) => i);
  if (!q) return all;
  return all.filter((i) => (rows[i] as Cell[]).some((c) => cellText(c).toLocaleLowerCase().includes(q)));
}

export interface ColumnStats {
  name: string;
  count: number;
  empty: number;
  unique: number;
  /** Set when every non-empty cell is a number. */
  numeric: { min: number; max: number; mean: number } | null;
}

export function columnStats(table: TableData, indices?: number[]): ColumnStats[] {
  const rowIdx = indices ?? table.rows.map((_, i) => i);
  return table.headers.map((name, col) => {
    let empty = 0;
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    let numbers = 0;
    const unique = new Set<string>();
    for (const i of rowIdx) {
      const cell = table.rows[i]?.[col] ?? null;
      if (isEmpty(cell)) {
        empty++;
        continue;
      }
      unique.add(cellText(cell));
      const n = toNumber(cell);
      if (n !== null) {
        numbers++;
        sum += n;
        if (n < min) min = n;
        if (n > max) max = n;
      }
    }
    const count = rowIdx.length - empty;
    return {
      name,
      count,
      empty,
      unique: unique.size,
      numeric: count > 0 && numbers === count ? { min, max, mean: sum / numbers } : null,
    };
  });
}

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });
export const formatNumber = (n: number): string => number.format(n);
