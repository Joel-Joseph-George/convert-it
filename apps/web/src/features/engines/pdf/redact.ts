import { PDFDocument } from 'pdf-lib';
import { EngineError } from '../types';
import type { FractionRect } from '../pdfGeometry';
import { loadPdf, visibleSize } from './common';

/**
 * Redact PDF (secure): every page with a redaction box is rebuilt as a picture
 * with the boxes burned in black, so the text, images and vector content under
 * the boxes are gone from the file, not just covered. Those pages lose their
 * selectable text. Pages without boxes are copied as they are.
 *
 * The output is a new PDF: the original's metadata, bookmarks, attachments,
 * form and JavaScript are not carried over.
 */

/** Pixel rectangle covering `rect` on a `width` × `height` canvas, rounded outwards and grown by `bleed` pixels. */
export function boxToPixels(rect: FractionRect, width: number, height: number, bleed = 1): { x: number; y: number; w: number; h: number } {
  const x0 = Math.max(0, Math.floor(rect.x * width) - bleed);
  const y0 = Math.max(0, Math.floor(rect.y * height) - bleed);
  const x1 = Math.min(width, Math.ceil((rect.x + rect.w) * width) + bleed);
  const y1 = Math.min(height, Math.ceil((rect.y + rect.h) * height) + bleed);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/** Paint the boxes solid black onto a canvas that shows the whole page. */
export function burnBoxes(ctx: CanvasRenderingContext2D, boxes: readonly FractionRect[], width: number, height: number): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000000';
  for (const box of boxes) {
    const r = boxToPixels(box, width, height);
    if (r.w > 0 && r.h > 0) ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  ctx.restore();
}

/** Turns a page (0-based) into a JPEG or PNG of the page as displayed, with `boxes` burned in. */
export type Rasterize = (pageIndex: number, boxes: FractionRect[]) => Promise<{ bytes: Uint8Array; kind: 'jpg' | 'png' }>;

export async function buildRedactedPdf(
  input: ArrayBuffer | Uint8Array,
  redactions: ReadonlyMap<number, FractionRect[]>,
  rasterize: Rasterize,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
  name?: string,
): Promise<{ bytes: Uint8Array; redactedPages: number }> {
  const src = await loadPdf(input, name);
  const count = src.getPageCount();
  const marked = [...redactions.entries()].filter(([i, boxes]) => i >= 0 && i < count && boxes.length > 0);
  if (marked.length === 0) throw new EngineError('INVALID_OPTIONS', 'Draw at least one box over what you want to redact.');
  const out = await PDFDocument.create();
  for (let i = 0; i < count; i++) {
    if (options.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
    const boxes = redactions.get(i) ?? [];
    if (boxes.length === 0) {
      const [copy] = await out.copyPages(src, [i]);
      if (copy) out.addPage(copy);
    } else {
      const page = src.getPage(i);
      const { width, height } = visibleSize(page);
      const image = await rasterize(i, boxes);
      const embedded = image.kind === 'png' ? await out.embedPng(image.bytes) : await out.embedJpg(image.bytes);
      out.addPage([width, height]).drawImage(embedded, { x: 0, y: 0, width, height });
    }
    options.onProgress?.((i + 1) / count);
  }
  return { bytes: await out.save(), redactedPages: marked.length };
}
