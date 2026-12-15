import { PDFDocument } from 'pdf-lib';
import { loadPdf } from './common';

/**
 * Merge front and back scans: a scanner without duplex gives one PDF of the
 * fronts and one of the backs (usually backwards, because the stack was turned
 * over). Interleave them into one PDF in reading order.
 */

export interface PageRef {
  from: 'front' | 'back';
  index: number;
}

/**
 * The page order: front 1, back 1, front 2, back 2… When one file has more
 * pages, its extra pages go at the end.
 */
export function interleaveOrder(fronts: number, backs: number, backsReversed: boolean): PageRef[] {
  const order: PageRef[] = [];
  const backAt = (i: number): number => (backsReversed ? backs - 1 - i : i);
  for (let i = 0; i < Math.max(fronts, backs); i++) {
    if (i < fronts) order.push({ from: 'front', index: i });
    if (i < backs) order.push({ from: 'back', index: backAt(i) });
  }
  return order;
}

export async function mergeScans(
  fronts: ArrayBuffer | Uint8Array,
  backs: ArrayBuffer | Uint8Array,
  options: { backsReversed: boolean; frontName?: string; backName?: string },
): Promise<{ bytes: Uint8Array; pages: number; mismatch: boolean }> {
  const front = await loadPdf(fronts, options.frontName);
  const back = await loadPdf(backs, options.backName);
  const order = interleaveOrder(front.getPageCount(), back.getPageCount(), options.backsReversed);
  const out = await PDFDocument.create({ updateMetadata: false });
  const fromFront = await out.copyPages(front, front.getPageIndices());
  const fromBack = await out.copyPages(back, back.getPageIndices());
  for (const ref of order) {
    const page = ref.from === 'front' ? fromFront[ref.index] : fromBack[ref.index];
    if (page) out.addPage(page);
  }
  const title = front.getTitle();
  if (title) out.setTitle(title);
  return { bytes: await out.save(), pages: order.length, mismatch: front.getPageCount() !== back.getPageCount() };
}
