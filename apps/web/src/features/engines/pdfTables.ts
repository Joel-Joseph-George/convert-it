import type * as PdfJs from 'pdfjs-dist';
import type { BrowserEngine, ConvertContext, ConvertResult } from './types';
import { EngineError } from './types';

/**
 * PDF tables to Excel or CSV, in the browser. Lattice mode follows the ruling
 * lines a table is drawn with (the same method pdfplumber uses); stream mode
 * groups text into rows and columns by position, for tables without lines.
 */

export type Table = string[][];

export interface Word {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface HLine { y: number; x0: number; x1: number }
export interface VLine { x: number; y0: number; y1: number }

/** How close (in points) two lines must be to count as the same grid line. */
const SNAP = 2.5;
/** Lines must be at least this long to count. */
const MIN_LINE = 4;

/** Group nearby values; returns the average of each group, ascending. */
export function cluster(values: number[], tolerance: number): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const v of sorted) {
    const last = groups[groups.length - 1];
    const tail = last?.[last.length - 1];
    if (last && tail !== undefined && v - tail <= tolerance) last.push(v);
    else groups.push([v]);
  }
  return groups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

export type Matrix = [number, number, number, number, number, number];
/** `n` applied before `m`, as the PDF `cm` operator does. */
export const multiply = (m: Matrix, n: number[]): Matrix => {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = n;
  return [
    m[0] * a + m[2] * b,
    m[1] * a + m[3] * b,
    m[0] * c + m[2] * d,
    m[1] * c + m[3] * d,
    m[0] * e + m[2] * f + m[4],
    m[1] * e + m[3] * f + m[5],
  ];
};

/** Horizontal and vertical line segments drawn on the page, in top-down coordinates. */
export async function ruledLines(page: PdfJs.PDFPageProxy, OPS: typeof PdfJs.OPS, pageHeight: number): Promise<{ h: HLine[]; v: VLine[] }> {
  const list = await page.getOperatorList();
  const h: HLine[] = [];
  const v: VLine[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  const apply = (x: number, y: number): [number, number] => [ctm[0] * x + ctm[2] * y + ctm[4], pageHeight - (ctm[1] * x + ctm[3] * y + ctm[5])];
  const segment = (a: [number, number], b: [number, number]): void => {
    const dx = Math.abs(a[0] - b[0]);
    const dy = Math.abs(a[1] - b[1]);
    if (dy < 1.5 && dx > MIN_LINE) h.push({ y: (a[1] + b[1]) / 2, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]) });
    else if (dx < 1.5 && dy > MIN_LINE) v.push({ x: (a[0] + b[0]) / 2, y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) });
  };

  for (let k = 0; k < list.fnArray.length; k++) {
    const fn = list.fnArray[k];
    const args = list.argsArray[k] as unknown[];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = multiply(ctm, args as number[]);
    else if (fn === OPS.constructPath) {
      // pdf.js 6 packs the path as [op, ...coords]: 0 moveTo, 1 lineTo, 2 curveTo, 3 quadraticCurveTo, 4 closePath.
      const data = (args[1] as ArrayLike<number>[] | undefined)?.[0];
      if (!data) continue;
      const at = (n: number): number => data[n] ?? 0;
      let i = 0;
      let current: [number, number] | null = null;
      let start: [number, number] | null = null;
      while (i < data.length) {
        const op = data[i++];
        if (op === 0) {
          current = start = apply(at(i), at(i + 1));
          i += 2;
        } else if (op === 1) {
          const next = apply(at(i), at(i + 1));
          i += 2;
          if (current) segment(current, next);
          current = next;
        } else if (op === 2) {
          i += 6;
          current = apply(at(i - 2), at(i - 1));
        } else if (op === 3) {
          i += 4;
          current = apply(at(i - 2), at(i - 1));
        } else if (op === 4) {
          if (current && start) segment(current, start);
          current = start;
        } else break;
      }
    }
  }
  return { h, v };
}

const crosses = (h: HLine, v: VLine): boolean => v.x >= h.x0 - SNAP && v.x <= h.x1 + SNAP && h.y >= v.y0 - SNAP && h.y <= v.y1 + SNAP;

function placeWords(words: Word[], ys: number[], xs: number[]): Table {
  const rows: Table = Array.from({ length: ys.length - 1 }, () => Array<string>(xs.length - 1).fill(''));
  for (const w of words) {
    const cx = w.x + w.width / 2;
    const cy = w.y + w.height / 2;
    const r = ys.findIndex((y, i) => cy >= y && cy < (ys[i + 1] ?? -Infinity));
    const c = xs.findIndex((x, i) => cx >= x && cx < (xs[i + 1] ?? -Infinity));
    const row = rows[r];
    if (!row || c < 0) continue;
    row[c] = row[c] ? `${row[c]} ${w.text}` : w.text;
  }
  // Drop rows and columns left empty by merged cells or decoration.
  const keep = (xs.slice(1)).map((_, c) => rows.some((row) => row[c]));
  return rows.filter((row) => row.some(Boolean)).map((row) => row.filter((_, c) => keep[c]));
}

/** A ruled table and the box it is drawn in, in top-down page coordinates. */
export interface TableBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
  rows: Table;
}

/** Tables drawn with ruling lines, with where they sit: lines that cross each other form one table. */
export function latticeTableBoxes(words: Word[], h: HLine[], v: VLine[], pageWidth: number, pageHeight: number): TableBox[] {
  // Ignore page borders and lines that touch fewer than two lines of the other direction.
  const hs = h.filter((line) => line.x1 - line.x0 < pageWidth * 0.85 && v.filter((vl) => crosses(line, vl)).length >= 2);
  const vs = v.filter((line) => line.y1 - line.y0 < pageHeight * 0.85 && h.filter((hl) => crosses(hl, line)).length >= 2);

  const lines = [...hs.map((l) => ({ kind: 'h' as const, l })), ...vs.map((l) => ({ kind: 'v' as const, l }))];
  const parent = lines.map((_, i) => i);
  const find = (i: number): number => {
    const p = parent[i] ?? i;
    return p === i ? i : (parent[i] = find(p));
  };
  lines.forEach((a, i) => {
    if (a.kind !== 'h') return;
    lines.forEach((b, j) => {
      if (b.kind === 'v' && crosses(a.l, b.l)) parent[find(i)] = find(j);
    });
  });
  const groups = new Map<number, typeof lines>();
  lines.forEach((line, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), line]);
  });

  const tables: TableBox[] = [];
  for (const group of groups.values()) {
    const ys = cluster(group.filter((g) => g.kind === 'h').map((g) => (g.l as HLine).y), SNAP);
    const xs = cluster(group.filter((g) => g.kind === 'v').map((g) => (g.l as VLine).x), SNAP);
    if (ys.length < 2 || xs.length < 2) continue;
    const rows = placeWords(words, ys, xs);
    // A box around a paragraph or a card is not a table: need two rows and two columns.
    if (rows.length >= 2 && (rows[0]?.length ?? 0) >= 2) {
      tables.push({ top: ys[0] ?? 0, bottom: ys[ys.length - 1] ?? 0, left: xs[0] ?? 0, right: xs[xs.length - 1] ?? 0, rows });
    }
  }
  return tables.sort((a, b) => a.top - b.top);
}

/** Tables drawn with ruling lines, top one first. */
export function latticeTables(words: Word[], h: HLine[], v: VLine[], pageWidth: number, pageHeight: number): Table[] {
  return latticeTableBoxes(words, h, v, pageWidth, pageHeight).map((t) => t.rows);
}

/**
 * Tables without lines. Words on one baseline that are close together are one
 * cell; a row is a line with at least two cells, a table is two or more such
 * rows in a row, and its columns are where its cells start. Ordinary text
 * between tables (one cell per line) is left out.
 */
export function streamTables(words: Word[]): Table[] {
  if (words.length === 0) return [];
  const lineYs = cluster(words.map((w) => w.y), 3);
  const lines = lineYs.map((y) => {
    const cells: Word[] = [];
    for (const w of words.filter((word) => Math.abs(word.y - y) <= 3).sort((a, b) => a.x - b.x)) {
      const last = cells[cells.length - 1];
      // A gap narrower than about half a letter height is a space inside a cell.
      if (last && w.x - (last.x + last.width) < Math.max(last.height, w.height) * 0.6) {
        cells[cells.length - 1] = { ...last, text: `${last.text} ${w.text}`, width: w.x + w.width - last.x };
      } else cells.push({ ...w });
    }
    return { y, height: Math.max(...cells.map((c) => c.height)), cells };
  });

  // Runs of consecutive lines with two or more cells, split at a large vertical gap.
  const blocks: (typeof lines)[] = [];
  let run: typeof lines = [];
  lines.forEach((line, i) => {
    const prev = lines[i - 1];
    const near = prev && line.y - prev.y < Math.max(line.height, prev.height) * 3;
    if (line.cells.length >= 2 && (run.length === 0 || near)) run.push(line);
    else {
      if (run.length >= 2) blocks.push(run);
      run = line.cells.length >= 2 ? [line] : [];
    }
  });
  if (run.length >= 2) blocks.push(run);

  return blocks.map((block) => {
    const starts = block.flatMap((line) => line.cells.map((c) => c.x));
    // A column must start a cell on at least two rows; one-off positions belong to the column on their left.
    let columns = cluster(starts, 12).filter((x) => block.length < 3 || block.filter((line) => line.cells.some((c) => Math.abs(c.x - x) <= 12)).length >= 2);
    if (columns.length === 0) columns = [Math.min(...starts)];
    return block.map((line) => {
      const row = columns.map(() => '');
      for (const cell of line.cells) {
        let c = 0;
        columns.forEach((x, i) => {
          if (cell.x >= x - 12) c = i;
        });
        row[c] = row[c] ? `${row[c]} ${cell.text}` : cell.text;
      }
      return row;
    });
  });
}

/** "1,234.5" and "-12" become numbers; IDs like "007" stay text. */
export function asCellValue(text: string): string | number {
  const t = text.trim();
  if (/^-?(0|[1-9]\d{0,2}(,\d{3})+|[1-9]\d*)(\.\d+)?$/.test(t) || /^-?0\.\d+$/.test(t)) return Number(t.replace(/,/g, ''));
  return t;
}

function csvLine(row: (string | number)[]): string {
  return row.map((v) => (/[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(',');
}

async function extract(file: File, mode: string, ctx: ConvertContext, index: number, total: number): Promise<{ page: number; tables: Table[] }[]> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = `${__VENDOR__.pdfjs}/pdf.worker.min.mjs`;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    let pdf: PdfJs.PDFDocumentProxy;
    try {
      pdf = await task.promise;
    } catch (err) {
      if ((err as Error).name === 'PasswordException') throw new EngineError('INVALID_OPTIONS', 'This PDF is password protected. Unlock it first.');
      throw new EngineError('FILE_CORRUPT', `"${file.name}" could not be read as a PDF.`);
    }
    const pages: { page: number; tables: Table[] }[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
      const page = await pdf.getPage(p);
      const { width, height } = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const words: Word[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const size = Math.hypot(item.transform[2] as number, item.transform[3] as number) || item.height;
        words.push({ text: item.str.trim(), x: item.transform[4] as number, y: height - (item.transform[5] as number) - size, width: item.width, height: size });
      }
      let tables: Table[];
      if (mode === 'stream') {
        tables = streamTables(words);
      } else {
        const { h, v } = await ruledLines(page, pdfjs.OPS, height);
        tables = latticeTables(words, h, v, width, height);
      }
      if (tables.length) pages.push({ page: p, tables });
      page.cleanup();
      ctx.onProgress(Math.round(((index + p / pdf.numPages) / total) * 95));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

export const pdfTablesEngine: BrowserEngine = {
  id: 'pdf-tables',
  async run(files, options, targetFormat, ctx): Promise<ConvertResult[]> {
    const mode = String(options.mode ?? 'lattice');
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      const pages = await extract(file, mode, ctx, i, files.length);
      if (pages.length === 0) {
        throw new EngineError(
          'NO_TABLES_FOUND',
          mode === 'stream'
            ? `No tables found in "${file.name}". If it is a scan, run OCR PDF on it first, then try again.`
            : `No ruled tables found in "${file.name}". Try the Stream mode for tables without lines. If it is a scan, run OCR PDF on it first.`
        );
      }
      const base = file.name.replace(/\.pdf$/i, '') || 'tables';
      if (targetFormat === 'csv') {
        const blocks = pages.flatMap((p) => p.tables).map((t) => t.map((row) => csvLine(row.map(asCellValue))).join('\r\n'));
        const blob = new Blob(['﻿' + blocks.join('\r\n\r\n') + '\r\n'], { type: 'text/csv' });
        results.push({ filename: `${base}.csv`, blob, mime: 'text/csv', sizeBytes: blob.size });
      } else {
        const XLSX = await import('xlsx');
        const book = XLSX.utils.book_new();
        for (const { page, tables } of pages) {
          const rows = tables.flatMap((t, k) => (k ? [[], ...t] : t)).map((row) => row.map(asCellValue));
          XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), `Page ${page}`);
        }
        const bytes = XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
        const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        const blob = new Blob([bytes], { type: mime });
        results.push({ filename: `${base}.xlsx`, blob, mime, sizeBytes: blob.size });
      }
    }
    ctx.onProgress(100);
    return results;
  },
};
