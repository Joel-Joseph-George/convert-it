import { PDFDocument, degrees, rgb, type PDFEmbeddedPage, type PDFPage } from 'pdf-lib';
import { EngineError } from '../types';
import { loadPdf, visibleSize } from './common';

/**
 * Resize pages, add margins and N-up: each source page is embedded as a form
 * XObject and drawn, scaled and centred, on a new sheet. Text and vector
 * content stay sharp and selectable. Links, comments and form fields are not
 * carried over (only what is drawn on the page).
 */

export type PaperName = 'a3' | 'a4' | 'a5' | 'letter' | 'legal' | 'tabloid';
export const PAPER_PT: Record<PaperName, [number, number]> = {
  a3: [841.89, 1190.55],
  a4: [595.28, 841.89],
  a5: [419.53, 595.28],
  letter: [612, 792],
  legal: [612, 1008],
  tabloid: [792, 1224],
};
export type Orientation = 'auto' | 'portrait' | 'landscape';

interface Size {
  width: number;
  height: number;
}

/** The biggest scale and centred position for `content` inside `box`. */
export function fitInto(content: Size, box: { x: number; y: number; width: number; height: number }): { x: number; y: number; scale: number } {
  if (content.width <= 0 || content.height <= 0 || box.width <= 0 || box.height <= 0) return { x: box.x, y: box.y, scale: 0 };
  const scale = Math.min(box.width / content.width, box.height / content.height);
  return {
    x: box.x + (box.width - content.width * scale) / 2,
    y: box.y + (box.height - content.height * scale) / 2,
    scale,
  };
}

/** A paper size turned to the orientation asked for; 'auto' follows the page being placed. */
export function orient(paper: [number, number], orientation: Orientation, page: Size): [number, number] {
  const [a, b] = paper;
  const short = Math.min(a, b);
  const long = Math.max(a, b);
  const landscape = orientation === 'landscape' || (orientation === 'auto' && page.width > page.height);
  return landscape ? [long, short] : [short, long];
}

/** Embed every page of `src` into `out`, cut to its visible area. Pages with no content come back as null. */
async function embedAll(out: PDFDocument, src: PDFDocument): Promise<(PDFEmbeddedPage | null)[]> {
  const result: (PDFEmbeddedPage | null)[] = [];
  for (const page of src.getPages()) {
    if (!page.node.Contents()) {
      result.push(null);
      continue;
    }
    const box = page.getCropBox();
    try {
      result.push(
        await out.embedPage(page, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height }),
      );
    } catch {
      result.push(null);
    }
  }
  return result;
}

/**
 * Draw an embedded page so it reads the right way up (honouring the source
 * page's /Rotate), its displayed bottom-left corner at (x, y), at `scale`.
 */
function drawUpright(target: PDFPage, embedded: PDFEmbeddedPage, rotation: number, x: number, y: number, scale: number): void {
  const r = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
  const w = embedded.width * scale;
  const h = embedded.height * scale;
  // Turning clockwise by r is pdf-lib's counter-clockwise -r around the drawing origin.
  const origin =
    r === 90 ? { x, y: y + w } : r === 180 ? { x: x + w, y: y + h } : r === 270 ? { x: x + h, y } : { x, y };
  target.drawPage(embedded, { x: origin.x, y: origin.y, xScale: scale, yScale: scale, rotate: degrees(-r) });
}

async function startOutput(src: PDFDocument): Promise<PDFDocument> {
  const out = await PDFDocument.create({ updateMetadata: false });
  const title = src.getTitle();
  if (title) out.setTitle(title);
  const author = src.getAuthor();
  if (author) out.setAuthor(author);
  return out;
}

// ---------- Resize pages / add margins ----------

export interface ResizeOptions {
  /** 'paper': every page becomes this paper size, content scaled to fit. 'margin': pages grow by the margin. */
  mode: 'paper' | 'margin';
  paper: PaperName;
  orientation: Orientation;
  /** Points of white space around the content on every side. */
  margin: number;
}

export async function resizePages(input: ArrayBuffer | Uint8Array, options: ResizeOptions, name?: string): Promise<Uint8Array> {
  const src = await loadPdf(input, name);
  const out = await startOutput(src);
  const embedded = await embedAll(out, src);
  const margin = Math.max(0, Math.min(500, Number.isFinite(options.margin) ? options.margin : 0));
  src.getPages().forEach((page, i) => {
    const shown = visibleSize(page);
    const [w, h] =
      options.mode === 'margin'
        ? [shown.width + margin * 2, shown.height + margin * 2]
        : orient(PAPER_PT[options.paper] ?? PAPER_PT.a4, options.orientation, shown);
    if (w - margin * 2 < 10 || h - margin * 2 < 10) {
      throw new EngineError('INVALID_OPTIONS', 'The margin leaves no room for the page. Use a smaller margin.');
    }
    const sheet = out.addPage([w, h]);
    const one = embedded[i];
    if (!one) return;
    const fit = fitInto(shown, { x: margin, y: margin, width: w - margin * 2, height: h - margin * 2 });
    drawUpright(sheet, one, page.getRotation().angle, fit.x, fit.y, fit.scale);
  });
  return out.save();
}

// ---------- N-up ----------

export type PerSheet = 2 | 4 | 6 | 9;
export type NupOrder = 'across' | 'down';

const GRIDS: Record<PerSheet, [number, number][]> = {
  2: [
    [2, 1],
    [1, 2],
  ],
  4: [[2, 2]],
  6: [
    [3, 2],
    [2, 3],
  ],
  9: [[3, 3]],
};

export interface Layout {
  sheet: [number, number];
  cols: number;
  rows: number;
}

/**
 * Pick the sheet orientation and grid that show `page` biggest. `base` is the
 * sheet size before turning; portrait wins a tie.
 */
export function chooseLayout(perSheet: PerSheet, base: [number, number], page: Size, gap: number, margin: number): Layout {
  const short = Math.min(...base);
  const long = Math.max(...base);
  let best: Layout & { scale: number } = { sheet: [short, long], cols: 1, rows: 1, scale: -1 };
  for (const sheet of [
    [short, long],
    [long, short],
  ] as [number, number][]) {
    for (const [cols, rows] of GRIDS[perSheet]) {
      const cellW = (sheet[0] - margin * 2 - gap * (cols - 1)) / cols;
      const cellH = (sheet[1] - margin * 2 - gap * (rows - 1)) / rows;
      const scale = Math.min(cellW / page.width, cellH / page.height);
      if (scale > best.scale + 1e-9) best = { sheet, cols, rows, scale };
    }
  }
  return { sheet: best.sheet, cols: best.cols, rows: best.rows };
}

/** Column and row of the n-th slot on a sheet (0-based, top row first). */
export function slotPosition(n: number, cols: number, rows: number, order: NupOrder): { col: number; row: number } {
  return order === 'down' ? { col: Math.floor(n / rows), row: n % rows } : { col: n % cols, row: Math.floor(n / cols) };
}

export interface NupOptions {
  perSheet: PerSheet;
  order: NupOrder;
  /** 'auto' keeps the size of the first page. */
  paper: PaperName | 'auto';
  /** Points between the pages. */
  gap: number;
  /** Points around the edge of each sheet. */
  margin: number;
  /** A thin frame around each page. */
  border: boolean;
}

export async function nUp(input: ArrayBuffer | Uint8Array, options: NupOptions, name?: string): Promise<Uint8Array> {
  const src = await loadPdf(input, name);
  const perSheet: PerSheet = ([2, 4, 6, 9] as const).includes(options.perSheet) ? options.perSheet : 4;
  const out = await startOutput(src);
  const embedded = await embedAll(out, src);
  const pages = src.getPages();
  const first = pages[0];
  if (!first) throw new EngineError('FILE_CORRUPT', 'This PDF has no pages.');
  const firstSize = visibleSize(first);
  const base: [number, number] = options.paper === 'auto' ? [firstSize.width, firstSize.height] : (PAPER_PT[options.paper] ?? PAPER_PT.a4);
  const gap = Math.max(0, Math.min(200, Number.isFinite(options.gap) ? options.gap : 0));
  const margin = Math.max(0, Math.min(200, Number.isFinite(options.margin) ? options.margin : 0));
  const { sheet, cols, rows } = chooseLayout(perSheet, base, firstSize, gap, margin);
  const cellW = (sheet[0] - margin * 2 - gap * (cols - 1)) / cols;
  const cellH = (sheet[1] - margin * 2 - gap * (rows - 1)) / rows;
  if (cellW < 10 || cellH < 10) throw new EngineError('INVALID_OPTIONS', 'The gap and margin leave no room for the pages. Use smaller values.');

  let current: PDFPage | null = null;
  pages.forEach((page, i) => {
    const slot = i % perSheet;
    if (slot === 0) current = out.addPage(sheet);
    const target = current as unknown as PDFPage;
    const { col, row } = slotPosition(slot, cols, rows, options.order === 'down' ? 'down' : 'across');
    const cell = {
      x: margin + col * (cellW + gap),
      // Rows count from the top of the sheet.
      y: sheet[1] - margin - (row + 1) * cellH - row * gap,
      width: cellW,
      height: cellH,
    };
    const shown = visibleSize(page);
    const fit = fitInto(shown, cell);
    const one = embedded[i];
    if (one) drawUpright(target, one, page.getRotation().angle, fit.x, fit.y, fit.scale);
    if (options.border) {
      target.drawRectangle({
        x: fit.x,
        y: fit.y,
        width: shown.width * fit.scale,
        height: shown.height * fit.scale,
        borderColor: rgb(0.6, 0.6, 0.6),
        borderWidth: 0.5,
      });
    }
  });
  return out.save();
}
