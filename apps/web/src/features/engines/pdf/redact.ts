import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString, PDFHexString, type PDFPage } from 'pdf-lib';
import { EngineError } from '../types';
import type { FractionRect } from '../pdfGeometry';
import { loadPdf, visibleSize } from './common';

/**
 * Redact PDF (secure): every page with a redaction box is rebuilt as a picture
 * with the boxes burned in black, so the text, images and vector content under
 * the boxes are gone from the file, not just covered. Those pages lose their
 * selectable text. Pages without boxes keep their content and text.
 *
 * The output is a new PDF: the original's metadata, bookmarks, attachments,
 * form and JavaScript are not carried over. Copying a page copies everything it
 * points to, so before a kept page is copied it is cut loose from the rest of
 * the file (see `detachPage`): otherwise a link or form field on it could drag
 * a redacted page's original content into the output.
 */

/** Page keys that can point at other pages or arbitrary objects (threads, actions, private data). */
const LOOSE_PAGE_KEYS = ['B', 'AA', 'PieceInfo', 'StructParents'];

/**
 * Strip a page of everything that can reach other pages: annotations (links,
 * comments, form widgets, which can point at redacted pages through /Dest, /P,
 * /IRT or a field's other widgets), article beads, page actions and private
 * data. Web links survive, rebuilt from just their rectangle and URL. Form
 * widgets should be flattened first so their visible values stay on the page.
 */
export function detachPage(page: PDFPage): void {
  const { node, doc } = page;
  const annots = node.Annots();
  const links: PDFDict[] = [];
  if (annots) {
    for (let i = 0; i < annots.size(); i++) {
      const annot = annots.lookupMaybe(i, PDFDict);
      if (annot?.lookupMaybe(PDFName.of('Subtype'), PDFName) !== PDFName.of('Link')) continue;
      const action = annot.lookupMaybe(PDFName.of('A'), PDFDict);
      if (action?.lookupMaybe(PDFName.of('S'), PDFName) !== PDFName.of('URI')) continue;
      const uri = action.lookupMaybe(PDFName.of('URI'), PDFString, PDFHexString);
      const rect = annot.lookupMaybe(PDFName.of('Rect'), PDFArray);
      if (!uri || !rect || rect.size() !== 4) continue;
      const box = rect.asRectangle();
      links.push(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [box.x, box.y, box.x + box.width, box.y + box.height],
          Border: [0, 0, 0],
          A: { S: 'URI', URI: PDFString.of(uri.decodeText()) },
        }),
      );
    }
  }
  if (links.length > 0) node.set(PDFName.of('Annots'), doc.context.obj(links.map((l) => doc.context.register(l))));
  else node.delete(PDFName.of('Annots'));
  for (const key of LOOSE_PAGE_KEYS) node.delete(PDFName.of(key));
}

/** Pixel rectangle covering `rect` on a `width` × `height` canvas, rounded outwards and grown by `bleed` pixels. */
export function boxToPixels(
  rect: FractionRect,
  width: number,
  height: number,
  bleed = 1,
): { x: number; y: number; w: number; h: number } {
  const x0 = Math.max(0, Math.floor(rect.x * width) - bleed);
  const y0 = Math.max(0, Math.floor(rect.y * height) - bleed);
  const x1 = Math.min(width, Math.ceil((rect.x + rect.w) * width) + bleed);
  const y1 = Math.min(height, Math.ceil((rect.y + rect.h) * height) + bleed);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/** Paint the boxes solid black onto a canvas that shows the whole page. */
export function burnBoxes(
  ctx: CanvasRenderingContext2D,
  boxes: readonly FractionRect[],
  width: number,
  height: number,
): void {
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
export type Rasterize = (
  pageIndex: number,
  boxes: FractionRect[],
) => Promise<{ bytes: Uint8Array; kind: 'jpg' | 'png' }>;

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
  if (marked.length === 0)
    throw new EngineError('INVALID_OPTIONS', 'Draw at least one box over what you want to redact.');
  // Bake visible form values into the kept pages' content before their widgets are stripped.
  try {
    src.getForm().flatten();
  } catch {
    // Helvetica can't redraw some values (Greek, CJK…): keep the appearances the PDF already has.
    try {
      src.getForm().flatten({ updateFieldAppearances: false });
    } catch {
      // A broken form: its widgets are dropped by detachPage instead.
    }
  }
  const out = await PDFDocument.create();
  for (let i = 0; i < count; i++) {
    if (options.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
    const boxes = redactions.get(i) ?? [];
    if (boxes.length === 0) {
      detachPage(src.getPage(i));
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
