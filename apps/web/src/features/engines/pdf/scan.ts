import { PDFDocument } from 'pdf-lib';
import { A4 } from '../pdfImages';

/**
 * Scan to PDF: straighten a photo of a page from its four corners (a
 * perspective warp), clean it up, and put the pages in a PDF.
 */

export interface Point {
  x: number;
  y: number;
}

/** Corners in order: top left, top right, bottom right, bottom left. */
export type Quad = [Point, Point, Point, Point];

export type ScanFilter = 'color' | 'gray' | 'bw';
export type ScanPaper = 'a4' | 'letter' | 'fit';

export const LETTER: [number, number] = [612, 792];
/** Longest side of a straightened page, in pixels (about 300 DPI on A4). */
export const MAX_SCAN_SIDE = 3508;
/** Most pixels in a straightened page. */
export const MAX_SCAN_PIXELS = 3508 * 2480;

export const FULL_QUAD: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/**
 * The 3×3 projective transform (as 8 numbers, the last entry being 1) that
 * maps each `from` point onto the matching `to` point. Throws if three of the
 * points are on one line.
 */
export function perspectiveTransform(from: Quad, to: Quad): number[] {
  // Each pair gives two equations in the eight unknowns a..h:
  // X = (a x + b y + c) / (g x + h y + 1),  Y = (d x + e y + f) / (g x + h y + 1)
  const m: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i] as Point;
    const { x: X, y: Y } = to[i] as Point;
    m.push([x, y, 1, 0, 0, 0, -x * X, -y * X, X]);
    m.push([0, 0, 0, x, y, 1, -x * Y, -y * Y, Y]);
  }
  // Gaussian elimination with partial pivoting.
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let r = col + 1; r < 8; r++) {
      if (Math.abs((m[r] as number[])[col] as number) > Math.abs((m[pivot] as number[])[col] as number)) pivot = r;
    }
    const top = m[pivot] as number[];
    if (Math.abs(top[col] as number) < 1e-12) throw new Error('The corners must not be on one line.');
    m[pivot] = m[col] as number[];
    m[col] = top;
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const row = m[r] as number[];
      const f = (row[col] as number) / (top[col] as number);
      if (f === 0) continue;
      for (let c = col; c < 9; c++) row[c] = (row[c] as number) - f * (top[c] as number);
    }
  }
  return m.map((row, i) => (row[8] as number) / (row[i] as number));
}

/** Apply a transform from perspectiveTransform to a point. */
export function project(t: number[], p: Point): Point {
  const [a = 1, b = 0, c = 0, d = 0, e = 1, f = 0, g = 0, h = 0] = t;
  const w = g * p.x + h * p.y + 1;
  return { x: (a * p.x + b * p.y + c) / w, y: (d * p.x + e * p.y + f) / w };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Whether the corners make a convex shape in clockwise order (on screen, y down), so the warp makes sense. */
export function isConvexQuad(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i] as Point;
    const b = q[(i + 1) % 4] as Point;
    const c = q[(i + 2) % 4] as Point;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return sign > 0;
}

/** Size of the straightened page: the longer of each pair of opposite edges, within the limits. */
export function quadOutputSize(q: Quad, maxSide = MAX_SCAN_SIDE, maxPixels = MAX_SCAN_PIXELS): { width: number; height: number } {
  const [tl, tr, br, bl] = q;
  let width = Math.max(distance(tl, tr), distance(bl, br));
  let height = Math.max(distance(tl, bl), distance(tr, br));
  const scale = Math.min(1, maxSide / Math.max(width, 1), maxSide / Math.max(height, 1), Math.sqrt(maxPixels / Math.max(width * height, 1)));
  width = Math.max(1, Math.floor(width * scale));
  height = Math.max(1, Math.floor(height * scale));
  return { width, height };
}

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Straighten the part of `src` inside `quad` (pixel corners) into a
 * `width` × `height` picture, sampling with bilinear interpolation.
 */
export function warpQuad(src: Pixels, quad: Quad, width: number, height: number): Pixels {
  const t = perspectiveTransform(
    [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ],
    quad,
  );
  const [a = 1, b = 0, c = 0, d = 0, e = 1, f = 0, g = 0, h = 0] = t;
  const out = new Uint8ClampedArray(width * height * 4);
  const sw = src.width;
  const sh = src.height;
  const s = src.data;
  for (let y = 0; y < height; y++) {
    const py = y + 0.5;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5;
      const w = g * px + h * py + 1;
      const sx = Math.min(Math.max((a * px + b * py + c) / w - 0.5, 0), sw - 1);
      const sy = Math.min(Math.max((d * px + e * py + f) / w - 0.5, 0), sh - 1);
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(x0 + 1, sw - 1);
      const y1 = Math.min(y0 + 1, sh - 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const o = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) {
        const top = (s[i00 + k] as number) * (1 - fx) + (s[i10 + k] as number) * fx;
        const bottom = (s[i01 + k] as number) * (1 - fx) + (s[i11 + k] as number) * fx;
        out[o + k] = top * (1 - fy) + bottom * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}

/** Make a page greyscale, or black and white (a threshold that follows the local brightness, so shadows don't go black). */
export function applyScanFilter(px: Pixels, filter: ScanFilter): void {
  if (filter === 'color') return;
  const { data, width, height } = px;
  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) {
    gray[j] = 0.299 * (data[i] as number) + 0.587 * (data[i + 1] as number) + 0.114 * (data[i + 2] as number);
  }
  if (filter === 'gray') {
    for (let i = 0, j = 0; j < gray.length; i += 4, j++) {
      const v = gray[j] as number;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
    }
    return;
  }
  // Black and white: compare each pixel with the mean of the square around it (integral image).
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y * width + x] as number;
      integral[(y + 1) * (width + 1) + x + 1] = (integral[y * (width + 1) + x + 1] as number) + row;
    }
  }
  const half = Math.max(7, Math.round(Math.min(width, height) / 32));
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - half);
    const y1 = Math.min(height, y + half + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - half);
      const x1 = Math.min(width, x + half + 1);
      const sum =
        (integral[y1 * (width + 1) + x1] as number) -
        (integral[y0 * (width + 1) + x1] as number) -
        (integral[y1 * (width + 1) + x0] as number) +
        (integral[y0 * (width + 1) + x0] as number);
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const v = (gray[y * width + x] as number) < mean * 0.88 ? 0 : 255;
      const i = (y * width + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
    }
  }
}

export interface ScanPage {
  /** JPEG bytes of the straightened page. */
  jpeg: Uint8Array;
  width: number;
  height: number;
}

/** Page size in points for a page picture: A4 or Letter turned to match it, or A4-wide with the picture's shape. */
export function scanPageSize(paper: ScanPaper, width: number, height: number): [number, number] {
  const landscape = width > height;
  if (paper === 'fit') {
    const w = landscape ? A4[1] : A4[0];
    return [w, (w * height) / width];
  }
  const [a, b] = paper === 'letter' ? LETTER : A4;
  return landscape ? [b, a] : [a, b];
}

/** One PDF page per picture, each picture as large as the page allows, centred. */
export async function buildScanPdf(pages: ScanPage[], paper: ScanPaper): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error('Add at least one page.');
  const doc = await PDFDocument.create();
  for (const p of pages) {
    const image = await doc.embedJpg(p.jpeg);
    const [pw, ph] = scanPageSize(paper, p.width, p.height);
    const scale = Math.min(pw / p.width, ph / p.height);
    const w = p.width * scale;
    const h = p.height * scale;
    doc.addPage([pw, ph]).drawImage(image, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return doc.save();
}

/** Names for scanned pages saved as pictures: one page alone, or numbered for a ZIP. */
export function scanImageNames(base: string, count: number): string[] {
  if (count === 1) return [`${base}.jpg`];
  const width = String(count).length < 2 ? 2 : String(count).length;
  return Array.from({ length: count }, (_, i) => `${base}_${String(i + 1).padStart(width, '0')}.jpg`);
}
