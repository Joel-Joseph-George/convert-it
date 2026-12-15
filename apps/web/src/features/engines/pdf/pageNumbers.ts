import { loadPdf } from './common';
import { cleanStyle, stampSlots, type Slot } from './headerFooter';

/** Add Page Numbers: write "1", "Page 1", "1 of N"… at the top or bottom of each page. */

export type NumberPosition = Slot;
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
  const style = cleanStyle(options, { fontSize: 11, margin: 28 });
  const start = Math.trunc(Number.isFinite(options.start) ? options.start : 1);
  const first = options.skipFirst ? 1 : 0;
  const total = start + (doc.getPageCount() - first) - 1;
  await stampSlots(
    doc,
    (index) => (index < first ? {} : { [options.position]: pageLabel(options.format, start + index - first, total) }),
    style,
  );
  return doc.save();
}
