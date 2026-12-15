import { StandardFonts, rgb, type PDFDocument, type PDFFont } from 'pdf-lib';
import { drawCenteredText, encodableText, loadPdf, visibleSize } from './common';

/**
 * Text in the six header and footer slots (top or bottom, left, centre or
 * right) of each page. Add Page Numbers and Header & Footer both write through
 * `stampSlots`, so they place text the same way.
 */

export type Slot = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';
export const SLOTS: readonly Slot[] = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'];

export interface StampStyle {
  fontSize: number;
  /** Distance from the page edge, in points. */
  margin: number;
}

/** Keep the font size and margin to sensible values. */
export function cleanStyle(style: Partial<StampStyle>, defaults: StampStyle): StampStyle {
  const size = Number(style.fontSize);
  const margin = Number(style.margin);
  return {
    fontSize: Math.min(72, Math.max(4, Number.isFinite(size) && size > 0 ? size : defaults.fontSize)),
    margin: Math.min(400, Math.max(0, Number.isFinite(margin) ? margin : defaults.margin)),
  };
}

/** Centre of a text `textW` × `textH` in `slot`, on a page `width` × `height` as the reader sees it. */
export function slotCenter(
  slot: Slot,
  page: { width: number; height: number },
  text: { width: number; height: number },
  margin: number,
): { cx: number; cy: number } {
  const [vertical, horizontal] = slot.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right'];
  const cx =
    horizontal === 'left' ? margin + text.width / 2 : horizontal === 'right' ? page.width - margin - text.width / 2 : page.width / 2;
  const cy = vertical === 'top' ? page.height - margin - text.height / 2 : margin + text.height / 2;
  return { cx, cy };
}

/**
 * Write the labels `labelsFor(index)` returns into their slots on every page.
 * A missing or empty label leaves that slot alone.
 */
export async function stampSlots(
  doc: PDFDocument,
  labelsFor: (index: number) => Partial<Record<Slot, string>>,
  style: StampStyle,
  font?: PDFFont,
): Promise<void> {
  const face = font ?? (await doc.embedFont(StandardFonts.Helvetica));
  const color = rgb(0.2, 0.2, 0.2);
  doc.getPages().forEach((page, index) => {
    const labels = labelsFor(index);
    const size = visibleSize(page);
    for (const slot of SLOTS) {
      const label = encodableText(face, (labels[slot] ?? '').replace(/[\r\n\t]+/g, ' ')).trim();
      if (!label) continue;
      const text = {
        width: face.widthOfTextAtSize(label, style.fontSize),
        height: face.heightAtSize(style.fontSize, { descender: false }),
      };
      const { cx, cy } = slotCenter(slot, size, text, style.margin);
      drawCenteredText(page, label, { font: face, size: style.fontSize, cx, cy, color });
    }
  });
}

// ---------- Header & footer ----------

export type DateStyle = 'iso' | 'long' | 'us';

export function formatDate(date: Date, style: DateStyle): string {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  if (style === 'us') return `${m}/${d}/${y}`;
  if (style === 'long') {
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return `${d} ${months[m - 1]} ${y}`;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export interface TokenValues {
  page: number;
  pages: number;
  file: string;
  date: string;
}

/** Replace {page}, {pages}, {file} and {date} (any letter case). Unknown {words} stay as typed. */
export function fillTokens(template: string, values: TokenValues): string {
  return template.replace(/\{(page|pages|file|date)\}/gi, (_, key: string) => {
    switch (key.toLowerCase()) {
      case 'page':
        return String(values.page);
      case 'pages':
        return String(values.pages);
      case 'file':
        return values.file;
      default:
        return values.date;
    }
  });
}

export interface HeaderFooterOptions extends StampStyle {
  slots: Partial<Record<Slot, string>>;
  /** Number of the first stamped page, for {page}. */
  start: number;
  /** Leave the first page (a cover) blank; the next page gets the first number. */
  skipFirst: boolean;
  /** File name for {file}, without the folder. */
  fileName: string;
  date: string;
}

export async function addHeaderFooter(input: ArrayBuffer | Uint8Array, options: HeaderFooterOptions, name?: string): Promise<Uint8Array> {
  const doc = await loadPdf(input, name);
  const style = cleanStyle(options, { fontSize: 10, margin: 28 });
  const start = Math.trunc(Number.isFinite(options.start) ? options.start : 1);
  const first = options.skipFirst ? 1 : 0;
  const count = doc.getPageCount();
  const pages = start + (count - first) - 1;
  await stampSlots(
    doc,
    (index) => {
      if (index < first) return {};
      const values = { page: start + index - first, pages, file: options.fileName, date: options.date };
      return Object.fromEntries(Object.entries(options.slots).map(([slot, text]) => [slot, fillTokens(text ?? '', values)]));
    },
    style,
  );
  return doc.save();
}
