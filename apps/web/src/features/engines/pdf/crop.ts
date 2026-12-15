import { EngineError } from '../types';
import { displayRectToBox, type FractionRect } from '../pdfGeometry';
import { loadPdf } from './common';

/**
 * Crop PDF: set each page's CropBox, the area a reader shows and prints. The
 * content outside stays in the file (it is hidden, not deleted), so cropping
 * can be undone later. Rectangles are fractions of the page as displayed.
 */

/** Smallest crop, as a fraction of the page side, so a slip of the mouse can't make an empty page. */
export const MIN_CROP = 0.02;

export function clampFraction(rect: FractionRect): FractionRect {
  const x = Math.min(Math.max(rect.x, 0), 1 - MIN_CROP);
  const y = Math.min(Math.max(rect.y, 0), 1 - MIN_CROP);
  const w = Math.min(Math.max(rect.w, MIN_CROP), 1 - x);
  const h = Math.min(Math.max(rect.h, MIN_CROP), 1 - y);
  return { x, y, w, h };
}

/**
 * The part of a rendered page that isn't (near) white, as fractions, or null
 * if the page is blank. `data` is RGBA, as from getImageData.
 */
export function contentBounds(data: Uint8ClampedArray, width: number, height: number, threshold = 240): FractionRect | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = row + x * 4;
      const a = data[i + 3] ?? 0;
      if (a < 16) continue;
      if ((data[i] ?? 255) < threshold || (data[i + 1] ?? 255) < threshold || (data[i + 2] ?? 255) < threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX / width, y: minY / height, w: (maxX + 1 - minX) / width, h: (maxY + 1 - minY) / height };
}

/** Grow a rectangle by `pad` (a fraction of the page) on every side, staying on the page. */
export function padRect(rect: FractionRect, pad: number): FractionRect {
  const x0 = Math.max(0, rect.x - pad);
  const y0 = Math.max(0, rect.y - pad);
  const x1 = Math.min(1, rect.x + rect.w + pad);
  const y1 = Math.min(1, rect.y + rect.h + pad);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The smallest rectangle around all of `rects`, or null if there are none. */
export function unionRects(rects: (FractionRect | null)[]): FractionRect | null {
  const present = rects.filter((r): r is FractionRect => r !== null);
  if (present.length === 0) return null;
  const x0 = Math.min(...present.map((r) => r.x));
  const y0 = Math.min(...present.map((r) => r.y));
  const x1 = Math.max(...present.map((r) => r.x + r.w));
  const y1 = Math.max(...present.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Apply crops: `cropFor(index)` gives the rectangle for a page (0-based), or
 * null to leave it as it is.
 */
export async function cropPages(
  input: ArrayBuffer | Uint8Array,
  cropFor: (index: number) => FractionRect | null,
  name?: string,
): Promise<Uint8Array> {
  const doc = await loadPdf(input, name);
  let changed = 0;
  doc.getPages().forEach((page, i) => {
    const rect = cropFor(i);
    if (!rect) return;
    const box = displayRectToBox(page.getRotation().angle, page.getCropBox(), clampFraction(rect));
    page.setCropBox(box.x, box.y, box.width, box.height);
    changed++;
  });
  if (changed === 0) throw new EngineError('INVALID_OPTIONS', 'Choose at least one page to crop.');
  return doc.save();
}
