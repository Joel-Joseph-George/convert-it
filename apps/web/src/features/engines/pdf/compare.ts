/**
 * Compare PDFs: a pixel difference between two rendered pages. Pure, so it is
 * easy to test; the page renders each side with pdf.js at the same width.
 */

export interface PixelImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface PixelDiff {
  /** Pixels that differ, counting area only one page covers. */
  changed: number;
  total: number;
  /** The first page faded, with changed pixels in red: RGBA, max width × max height. */
  overlay: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/**
 * Compare two RGBA images pixel by pixel. A pixel counts as changed when any
 * colour channel differs by more than `threshold` (0–255), which ignores the
 * faint anti-aliasing differences between two renders of the same page.
 */
export function diffPixels(a: PixelImage, b: PixelImage, threshold = 48): PixelDiff {
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const overlay = new Uint8ClampedArray(new ArrayBuffer(width * height * 4));
  let changed = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const inA = x < a.width && y < a.height;
      const inB = x < b.width && y < b.height;
      const ia = (y * a.width + x) * 4;
      const ib = (y * b.width + x) * 4;
      const ar = inA ? (a.data[ia] ?? 255) : 255;
      const ag = inA ? (a.data[ia + 1] ?? 255) : 255;
      const ab = inA ? (a.data[ia + 2] ?? 255) : 255;
      const br = inB ? (b.data[ib] ?? 255) : 255;
      const bg = inB ? (b.data[ib + 1] ?? 255) : 255;
      const bb = inB ? (b.data[ib + 2] ?? 255) : 255;
      const differs =
        inA !== inB || Math.abs(ar - br) > threshold || Math.abs(ag - bg) > threshold || Math.abs(ab - bb) > threshold;
      if (differs) {
        changed++;
        overlay[o] = 220;
        overlay[o + 1] = 38;
        overlay[o + 2] = 38;
      } else {
        // Faded grey of the page, so the changes stand out.
        const grey = Math.round(0.299 * ar + 0.587 * ag + 0.114 * ab);
        const faded = 255 - Math.round((255 - grey) * 0.25);
        overlay[o] = faded;
        overlay[o + 1] = faded;
        overlay[o + 2] = faded;
      }
      overlay[o + 3] = 255;
    }
  }
  return { changed, total: width * height, overlay, width, height };
}

/** Changed share of a page as a short label: "0%", "<0.1%", "3.4%". */
export function changeLabel(changed: number, total: number): string {
  if (changed === 0 || total === 0) return '0%';
  const pct = (changed / total) * 100;
  return pct < 0.1 ? '<0.1%' : `${pct.toFixed(1)}%`;
}
