import { StandardFonts, rgb } from 'pdf-lib';
import { drawCenteredText, loadPdf, visibleSize } from './common';

/** Add Page Numbers: write "1", "Page 1", "1 of N"… at the top or bottom of each page. */

export type NumberPosition = 'bottom-center' | 'bottom-left' | 'bottom-right' | 'top-center' | 'top-left' | 'top-right';
export type NumberFormat = 'n' | 'page-n' | 'n-of-total' | 'page-n-of-total';

export interface PageNumberOptions {
  position: NumberPosition;
  format: NumberFormat;
  /** The number on the first numbered page. */
  start: number;
  fontSize: number;
  /** Distance from the page edge, in points. */
  margin: number;
  /** Leave the first page (a cover) without a number. */
  skipFirst: boolean;
}

export function pageLabel(format: NumberFormat, n: number, total: number): string {
  switch (format) {
    case 'page-n':
      return `Page ${n}`;
    case 'n-of-total':
      return `${n} of ${total}`;
    case 'page-n-of-total':
      return `Page ${n} of ${total}`;
    default:
      return String(n);
  }
}

export async function addPageNumbers(input: ArrayBuffer | Uint8Array, options: PageNumberOptions, name?: string): Promise<Uint8Array> {
  const doc = await loadPdf(input, name);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const size = Math.min(72, Math.max(4, options.fontSize || 11));
  const margin = Math.max(0, Number.isFinite(options.margin) ? options.margin : 28);
  const start = Math.trunc(Number.isFinite(options.start) ? options.start : 1);
  const pages = doc.getPages();
  const first = options.skipFirst ? 1 : 0;
  const total = start + (pages.length - first) - 1;
  const [vertical, horizontal] = options.position.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right'];

  pages.forEach((page, index) => {
    if (index < first) return;
    const label = pageLabel(options.format, start + index - first, total);
    const { width, height } = visibleSize(page);
    const textWidth = font.widthOfTextAtSize(label, size);
    const textHeight = font.heightAtSize(size, { descender: false });
    const cx =
      horizontal === 'left' ? margin + textWidth / 2 : horizontal === 'right' ? width - margin - textWidth / 2 : width / 2;
    const cy = vertical === 'top' ? height - margin - textHeight / 2 : margin + textHeight / 2;
    drawCenteredText(page, label, { font, size, cx, cy, color: rgb(0.2, 0.2, 0.2) });
  });
  return doc.save();
}
