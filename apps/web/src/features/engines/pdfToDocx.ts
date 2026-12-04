import type * as PdfJs from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import type { BrowserEngine, ConvertContext, ConvertResult } from './types';
import { EngineError } from './types';
import { cluster, latticeTableBoxes, multiply, ruledLines, type Matrix, type TableBox } from './pdfTables';

/**
 * PDF to editable Word, in the browser: text, paragraphs, headings, bold,
 * italic and text colour, pictures, and tables drawn with lines. Everything is
 * placed top to bottom in reading order; exact positions and multi-column
 * layouts are not kept, so the tool stays labelled "best effort".
 */

interface Item {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
  font: string;
  bold: boolean;
  italic: boolean;
  /** Fill colour as "#rrggbb", when the drawing commands could be matched to the text. */
  color?: string;
  /** The text with only the spaces the page really drew (see matchGlyphs). */
  spelled?: string;
  /** Whether a real space was drawn between the previous text item and this one. */
  spaceBefore?: boolean;
  /** Join to the previous item exactly as written, without guessing a space from the gap. */
  tight?: boolean;
}

/** One drawn character and the fill colour it was drawn in; " " is a real space. */
export interface Glyph { ch: string; color: string }

/** A picture on the page, in top-down points. */
interface PlacedImage {
  top: number;
  left: number;
  width: number;
  height: number;
  id?: string;
  data?: ImageObject;
}
interface ImageObject { width: number; height: number; bitmap?: ImageBitmap; data?: Uint8ClampedArray | Uint8Array; kind?: number }
interface Line { y: number; x: number; right: number; size: number; items: Item[] }
/** `top` orders paragraphs among pictures and tables; text columns keep their reading order. */
interface Para { x: number; size: number; top: number; lines: Line[] }

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 11;
};

const toLine = (items: Item[]): Line => ({
  y: items[0]?.y ?? 0,
  x: items[0]?.x ?? 0,
  right: Math.max(...items.map((i) => i.x + i.width)),
  size: Math.max(...items.map((i) => i.size)),
  items,
});

/** Split a line wherever the gap is wide enough to be a gutter between columns. */
function segments(line: Line): Line[] {
  const parts: Item[][] = [];
  for (const item of line.items) {
    const part = parts[parts.length - 1];
    const prev = part?.[part.length - 1];
    if (part && prev && item.x - (prev.x + prev.width) < Math.max(prev.size * 2.5, 18)) part.push(item);
    else parts.push([item]);
  }
  return parts.map(toLine);
}

/** A new paragraph starts at a gap of more than about one blank line, a change of size or indent. */
function paragraphs(lines: Line[]): Para[] {
  const paras: Para[] = [];
  let previous: Line | undefined;
  for (const line of lines) {
    const current = paras[paras.length - 1];
    if (
      current && previous &&
      line.y - previous.y < previous.size * 1.6 &&
      Math.abs(line.size - previous.size) < 1 &&
      Math.abs(line.x - current.x) < 20
    ) {
      current.lines.push(line);
    } else {
      paras.push({ x: line.x, size: line.size, top: line.y - line.size, lines: [line] });
    }
    previous = line;
  }
  return paras;
}

/**
 * Group text items into lines (same baseline), then lines into paragraphs.
 * Where lines are split by a wide gutter into wide pieces of text, the page has
 * columns there: each column is read top to bottom before the next. Narrow
 * pieces (a borderless table, a row of figures) stay in row order.
 */
export function groupParagraphs(items: Item[], pageWidth = Infinity): Para[] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: Line[] = [];
  for (const item of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - item.y) < item.size * 0.5) last.items.push(item);
    else lines.push({ y: item.y, x: 0, right: 0, size: 0, items: [item] });
  }
  for (const line of lines) Object.assign(line, toLine(line.items.sort((a, b) => a.x - b.x)));

  const paras: Para[] = [];
  let plain: Line[] = [];
  const flush = (): void => {
    paras.push(...paragraphs(plain));
    plain = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line) break;
    const split = segments(line);
    const wide = (parts: Line[]): boolean => parts.length >= 2 && median(parts.map((s) => s.right - s.x)) >= pageWidth * 0.2;
    if (!wide(split)) {
      plain.push(line);
      i++;
      continue;
    }
    flush();
    // A run of column lines: lines split into wide pieces, and lines that sit inside one column.
    const block: Line[][] = [split];
    let j = i + 1;
    const starts = (): number[] => cluster(block.filter((b) => b.length >= 2).flatMap((b) => b.map((s) => s.x)), 10);
    while (j < lines.length) {
      const next = lines[j];
      const prev = lines[j - 1];
      if (!next || !prev || next.y - prev.y > Math.max(next.size, prev.size) * 2.2) break;
      const parts = segments(next);
      const columnStarts = starts();
      const inOneColumn = parts.length === 1 && columnStarts.some((x) => Math.abs(x - next.x) < 10) && next.right - next.x < pageWidth * 0.6;
      if (!wide(parts) && !inOneColumn) break;
      block.push(parts);
      j++;
    }
    const columns = starts();
    const top = line.y - line.size;
    const byColumn = columns.map(() => [] as Line[]);
    for (const parts of block) {
      for (const part of parts) {
        let c = 0;
        columns.forEach((x, k) => {
          if (part.x >= x - 10) c = k;
        });
        byColumn[c]?.push(part);
      }
    }
    // Keep the block's paragraphs together, column by column, at the block's place on the page.
    byColumn.flatMap((col) => paragraphs(col)).forEach((para, k) => paras.push({ ...para, top: top + k / 1000 }));
    i = j;
  }
  flush();
  return paras;
}

const nonSpace = (text: string): string[] => [...text.normalize('NFKC')].filter((ch) => !/\s/.test(ch));

/**
 * Text like "P R O D U C T  O V E R V I E W": a heading drawn one letter at a
 * time with extra spacing, which pdf.js reads back with a space between letters.
 */
export function looksLetterSpaced(text: string): boolean {
  const tokens = text.trim().split(/\s+/);
  return tokens.length >= 4 && tokens.filter((t) => [...t].length <= 2).length / tokens.length >= 0.6;
}

export interface GlyphMatch {
  color?: string;
  /** The item's characters with only the spaces the page drew. */
  spelled?: string;
  /** A space was drawn between the previous matched item and this one. */
  spaceBefore?: boolean;
}

/**
 * Match each text item to the characters the page drew, in order, to find its
 * colour and where the real spaces are: pdf.js adds a space wherever letters
 * are spread apart, which turns a letter-spaced heading into "P R O D U C T".
 * An item that can't be matched (an unusual font, text drawn out of order)
 * gets nothing: black, and the text as pdf.js read it.
 */
export function matchGlyphs(texts: string[], glyphs: Glyph[]): GlyphMatch[] {
  let at = 0;
  return texts.map((text) => {
    const want = nonSpace(text);
    if (want.length === 0) return {};
    const matchesAt = (start: number): number => {
      let g = start;
      for (const ch of want) {
        while (glyphs[g]?.ch === ' ') g++;
        if (glyphs[g]?.ch !== ch) return -1;
        g++;
      }
      return g;
    };
    const from = at;
    let start = at;
    while (glyphs[start]?.ch === ' ') start++;
    let end = matchesAt(start);
    // Out of step: look a little further ahead for this item's characters.
    for (let tries = 0; end < 0 && tries < 400 && start < glyphs.length; tries++) end = matchesAt(++start);
    if (end < 0) return {};
    at = end;
    const slice = glyphs.slice(start, end);
    return {
      color: slice[0]?.color,
      spelled: slice.map((g) => g.ch).join('').replace(/ +/g, ' ').trim(),
      spaceBefore: glyphs.slice(from, start).some((g) => g.ch === ' '),
    };
  });
}

/**
 * A line that reads as letters with spaces between them is rewritten with the
 * spaces the page really drew; without that information, runs of single
 * letters are joined by their spacing instead.
 */
export function respaceLine(items: Item[]): Item[] {
  const letterSpaced = looksLetterSpaced(items.map((i) => i.text.trim()).join(' '));
  if (!letterSpaced) return items;
  if (!items.every((i) => i.spelled !== undefined)) return mergeSpacedLetters(items);
  return items.map((item, k) => ({ ...item, text: (k > 0 && item.spaceBefore ? ' ' : '') + (item.spelled ?? item.text), tight: true }));
}

const hex = (value: unknown): string | undefined => {
  if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  if (Array.isArray(value) && value.length >= 3) {
    return '#' + value.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(Number(v)))).toString(16).padStart(2, '0')).join('');
  }
  return undefined;
};

/** Walk the page's drawing commands: the characters with their colours, and where pictures are drawn. */
function scanOps(list: { fnArray: number[]; argsArray: unknown[] }, OPS: typeof PdfJs.OPS, pageHeight: number): { glyphs: Glyph[]; images: PlacedImage[] } {
  const glyphs: Glyph[] = [];
  const images: PlacedImage[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  let color = '#000000';
  const stack: { ctm: Matrix; color: string }[] = [];
  const textOps = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);

  const place = (extra: Pick<PlacedImage, 'id' | 'data'>): void => {
    const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x = 0, y = 0]) => [ctm[0] * x + ctm[2] * y + ctm[4], pageHeight - (ctm[1] * x + ctm[3] * y + ctm[5])]);
    const xs = corners.map((c) => c[0] ?? 0);
    const ys = corners.map((c) => c[1] ?? 0);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    images.push({ left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top, ...extra });
  };

  for (let k = 0; k < list.fnArray.length; k++) {
    const fn = list.fnArray[k];
    const args = (list.argsArray[k] ?? []) as unknown[];
    if (fn === OPS.save || fn === OPS.paintFormXObjectBegin) {
      stack.push({ ctm, color });
      if (fn === OPS.paintFormXObjectBegin && Array.isArray(args[0])) ctm = multiply(ctm, args[0] as number[]);
    } else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) {
      ({ ctm, color } = stack.pop() ?? { ctm, color });
    } else if (fn === OPS.transform) {
      ctm = multiply(ctm, args as number[]);
    } else if (fn === OPS.setFillRGBColor) {
      color = hex(args[0]) ?? hex(args) ?? color;
    } else if (fn !== undefined && textOps.has(fn)) {
      const run = [...args].reverse().find(Array.isArray) as ({ unicode?: string; isSpace?: boolean } | number | null)[] | undefined;
      for (const g of run ?? []) {
        if (!g || typeof g !== 'object') continue;
        if (g.isSpace || g.unicode === ' ') glyphs.push({ ch: ' ', color });
        else for (const ch of nonSpace(g.unicode ?? '')) glyphs.push({ ch, color });
      }
    } else if (fn === OPS.paintImageXObject && typeof args[0] === 'string') {
      place({ id: args[0] });
    } else if (fn === OPS.paintInlineImageXObject && args[0] && typeof args[0] === 'object') {
      place({ data: args[0] as ImageObject });
    }
  }
  return { glyphs, images };
}

/**
 * The same kind of heading drawn as one text item per letter: four or more
 * single letters in a row, in one style, close together. They become one item,
 * with a space only where the gap is wider than the letter spacing.
 */
export function mergeSpacedLetters(items: Item[]): Item[] {
  const single = (item: Item | undefined): boolean => item !== undefined && [...item.text.trim()].length === 1;
  const gapAfter = (k: number): number => {
    const a = items[k];
    const b = items[k + 1];
    return a && b ? b.x - (a.x + a.width) : Infinity;
  };
  const out: Item[] = [];
  let i = 0;
  while (i < items.length) {
    const first = items[i];
    if (!first) break;
    let j = i;
    while (single(items[j]) && single(items[j + 1]) && items[j + 1]?.bold === first.bold && items[j + 1]?.size === first.size && gapAfter(j) < first.size * 1.5) j++;
    if (j - i + 1 >= 4) {
      const gaps = Array.from({ length: j - i }, (_, k) => gapAfter(i + k));
      const letterGap = Math.min(...gaps);
      let text = first.text.trim();
      for (let k = i + 1; k <= j; k++) text += ((gaps[k - i - 1] ?? 0) > letterGap + first.size * 0.15 ? ' ' : '') + (items[k]?.text.trim() ?? '');
      const last = items[j] ?? first;
      out.push({ ...first, text, width: last.x + last.width - first.x });
      i = j + 1;
    } else {
      out.push(first);
      i++;
    }
  }
  return out;
}

async function readPage(page: PdfJs.PDFPageProxy, OPS: typeof PdfJs.OPS, height: number): Promise<{ items: Item[]; images: PlacedImage[] }> {
  const content = await page.getTextContent();
  // Fonts are loaded while the operator list is built; their names tell bold and italic apart.
  const list = await page.getOperatorList();
  const { glyphs, images } = scanOps(list, OPS, height);
  const raws = content.items.filter((raw): raw is TextItem => 'str' in raw && Boolean(raw.str.trim()));
  const matched = matchGlyphs(raws.map((raw) => raw.str), glyphs);
  const items = raws.map((raw, i): Item => {
    let name = '';
    let bold = false;
    let italic = false;
    try {
      const font = page.commonObjs.has(raw.fontName) ? (page.commonObjs.get(raw.fontName) as { name?: string; bold?: boolean; italic?: boolean } | null) : null;
      name = (font?.name ?? '').replace(/^[A-Z]{6}\+/, '');
      bold = /bold|black|heavy|semibold/i.test(name) || Boolean(font?.bold);
      italic = /italic|oblique/i.test(name) || Boolean(font?.italic);
    } catch {
      // Font details are a nicety; plain text is still right without them.
    }
    const match = matched[i] ?? {};
    return {
      text: raw.str,
      x: raw.transform[4] as number,
      y: height - (raw.transform[5] as number),
      width: raw.width,
      size: Math.round(Math.hypot(raw.transform[2] as number, raw.transform[3] as number)) || 11,
      font: name.split(/[-,]/)[0] ?? '',
      bold,
      italic,
      color: match.color,
      spelled: match.spelled,
      spaceBefore: match.spaceBefore,
    };
  });
  return { items, images };
}

/** Pictures too small to matter (bullets, rules) and full-page backgrounds are left out. */
export function keepImage(image: { width: number; height: number }, pageWidth: number, pageHeight: number): boolean {
  if (image.width < 16 || image.height < 16) return false;
  return image.width * image.height < pageWidth * pageHeight * 0.85;
}

function imageObject(page: PdfJs.PDFPageProxy, image: PlacedImage): Promise<ImageObject | null> {
  if (image.data) return Promise.resolve(image.data);
  const id = image.id ?? '';
  const objs = id.startsWith('g_') ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 3000);
    try {
      objs.get(id, (value: ImageObject | null) => {
        clearTimeout(timer);
        resolve(value);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

/** Longest side of a picture in the Word file, in pixels; larger ones are scaled down. */
const MAX_IMAGE_SIDE = 2400;

/** A pdf.js picture as PNG bytes. */
async function pngBytes(img: ImageObject): Promise<Uint8Array | null> {
  const { width, height } = img;
  if (!width || !height) return null;
  const full = new OffscreenCanvas(width, height);
  const fullCtx = full.getContext('2d');
  if (!fullCtx) return null;
  if (img.bitmap) {
    fullCtx.drawImage(img.bitmap, 0, 0);
  } else if (img.data) {
    const rgba = new Uint8ClampedArray(width * height * 4);
    const src = img.data;
    if (img.kind === 1) {
      // One bit per pixel, rows padded to whole bytes; a set bit is white.
      const rowBytes = Math.ceil(width / 8);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const on = ((src[y * rowBytes + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
          rgba.fill(on ? 255 : 0, (y * width + x) * 4, (y * width + x) * 4 + 3);
          rgba[(y * width + x) * 4 + 3] = 255;
        }
      }
    } else if (img.kind === 2) {
      for (let i = 0, j = 0; i < width * height; i++, j += 3) {
        rgba[i * 4] = src[j] ?? 0;
        rgba[i * 4 + 1] = src[j + 1] ?? 0;
        rgba[i * 4 + 2] = src[j + 2] ?? 0;
        rgba[i * 4 + 3] = 255;
      }
    } else {
      rgba.set(src.subarray(0, rgba.length));
    }
    fullCtx.putImageData(new ImageData(rgba, width, height), 0, 0);
  } else {
    return null;
  }
  let canvas = full;
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
  if (scale < 1) {
    canvas = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale));
    canvas.getContext('2d')?.drawImage(full, 0, 0, canvas.width, canvas.height);
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}

const inside = (item: Item, box: TableBox): boolean => {
  const cx = item.x + item.width / 2;
  const cy = item.y - item.size / 3;
  return cx >= box.left && cx <= box.right && cy >= box.top && cy <= box.bottom;
};

async function convert(file: File, ctx: ConvertContext, index: number, total: number): Promise<Blob> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = `${__VENDOR__.pdfjs}/pdf.worker.min.mjs`;
  const D = await import('docx');
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    let pdf: PdfJs.PDFDocumentProxy;
    try {
      pdf = await task.promise;
    } catch (err) {
      if ((err as Error).name === 'PasswordException') throw new EngineError('INVALID_OPTIONS', 'This PDF is password protected. Unlock it first.');
      throw new EngineError('FILE_CORRUPT', `"${file.name}" could not be read as a PDF.`);
    }

    const sections: import('docx').ISectionOptions[] = [];
    let textFound = false;
    for (let p = 1; p <= pdf.numPages; p++) {
      if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
      const page = await pdf.getPage(p);
      const { width, height } = page.getViewport({ scale: 1 });
      const { items: allItems, images } = await readPage(page, pdfjs.OPS, height);
      if (allItems.length) textFound = true;

      // Tables drawn with lines become Word tables; their text is left out of the paragraphs.
      const { h, v } = await ruledLines(page, pdfjs.OPS, height);
      const words = allItems.map((i) => ({ text: i.text.trim(), x: i.x, y: i.y - i.size, width: i.width, height: i.size }));
      const tables = latticeTableBoxes(words, h, v, width, height);
      const items = allItems.filter((item) => !tables.some((box) => inside(item, box)));

      const paras = groupParagraphs(items, width);
      const body = median(paras.flatMap((pa) => pa.lines.map((l) => l.size)));
      const blocks: { top: number; node: import('docx').Paragraph | import('docx').Table }[] = [];

      for (const para of paras) {
        const runs: import('docx').TextRun[] = [];
        para.lines.forEach((line, li) => {
          const lineItems = respaceLine(line.items);
          lineItems.forEach((item, k) => {
            const prev = lineItems[k - 1];
            const gap = !item.tight && prev && item.x - (prev.x + prev.width) > item.size * 0.2 && !/\s$/.test(prev.text) ? ' ' : '';
            const lineJoin = li > 0 && k === 0 ? ' ' : '';
            const color = item.color && item.color !== '#000000' ? item.color.slice(1) : undefined;
            runs.push(new D.TextRun({
              text: lineJoin + gap + item.text,
              bold: item.bold,
              italics: item.italic,
              size: item.size * 2,
              font: item.font || undefined,
              color,
            }));
          });
        });
        const centered = para.x > 100 && para.lines.every((l) => Math.abs((l.x + l.right) / 2 - width / 2) < 15);
        const heading = para.size >= body + 6 ? D.HeadingLevel.HEADING_1 : para.size >= body + 2 ? D.HeadingLevel.HEADING_2 : undefined;
        blocks.push({
          top: para.top,
          node: new D.Paragraph({
            children: runs,
            heading,
            alignment: centered ? D.AlignmentType.CENTER : undefined,
            indent: centered ? undefined : { left: Math.max(0, Math.round((para.x - 72) * 20)) },
          }),
        });
      }

      for (const box of tables) {
        const columns = box.rows[0]?.length ?? 1;
        const columnWidth = Math.round(((box.right - box.left) * 20) / columns);
        blocks.push({
          top: box.top,
          node: new D.Table({
            width: { size: columnWidth * columns, type: D.WidthType.DXA },
            columnWidths: Array<number>(columns).fill(columnWidth),
            rows: box.rows.map((row) => new D.TableRow({
              children: row.map((cell) => new D.TableCell({
                width: { size: columnWidth, type: D.WidthType.DXA },
                children: [new D.Paragraph({ children: [new D.TextRun({ text: cell, size: Math.round(body * 2) })] })],
              })),
            })),
          }),
        });
      }

      const contentWidth = width - 144;
      for (const image of images.filter((img) => keepImage(img, width, height))) {
        const img = await imageObject(page, image);
        const data = img ? await pngBytes(img).catch(() => null) : null;
        if (!data) continue;
        // Fit the page's text area; keep its place from the left edge where there is room.
        const fit = Math.min(1, contentWidth / image.width);
        const w = image.width * fit;
        const indent = Math.max(0, Math.min(image.left - 72, contentWidth - w));
        blocks.push({
          top: image.top,
          node: new D.Paragraph({
            indent: { left: Math.round(indent * 20) },
            children: [new D.ImageRun({
              type: 'png',
              data,
              // Word sizes pictures in pixels at 96 per inch; PDF points are 72 per inch.
              transformation: { width: Math.round((w * 96) / 72), height: Math.round((image.height * fit * 96) / 72) },
            })],
          }),
        });
      }

      const children = blocks.sort((a, b) => a.top - b.top).map((b) => b.node);
      sections.push({
        properties: {
          page: {
            size: { width: Math.round(width * 20), height: Math.round(height * 20) },
            margin: { top: 720, bottom: 720, left: 1440, right: 1440 },
          },
        },
        children: children.length ? children : [new D.Paragraph('')],
      });
      page.cleanup();
      ctx.onProgress(Math.round(((index + p / pdf.numPages) / total) * 95));
    }

    if (!textFound) {
      throw new EngineError('CONVERSION_FAILED', `No text found in "${file.name}". If it is a scan, run OCR PDF on it first.`);
    }
    return await D.Packer.toBlob(new D.Document({ sections }));
  } finally {
    await task.destroy();
  }
}

export const pdfDocxEngine: BrowserEngine = {
  id: 'pdf-docx',
  async run(files, _options, _format, ctx): Promise<ConvertResult[]> {
    const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      const out = await convert(file, ctx, i, files.length);
      const blob = new Blob([out], { type: mime });
      const base = file.name.replace(/\.pdf$/i, '') || 'document';
      results.push({ filename: `${base}.docx`, blob, mime, sizeBytes: blob.size });
    }
    ctx.onProgress(100);
    return results;
  },
};
