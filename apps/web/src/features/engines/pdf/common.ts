import { PDFDocument, degrees, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
import { EngineError, type ConvertContext, type ConvertResult } from '../types';
import { displayRectToPdf, displaySize } from '../pdfGeometry';

/** Helpers shared by the PDF tools in this folder (watermark, page numbers, flatten, images). */

export type Options = Record<string, string | number | boolean>;

export function baseNameOf(file: File): string {
  return file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
}

export function pdfResult(bytes: Uint8Array, filename: string): ConvertResult {
  const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
  return { filename, blob, mime: 'application/pdf', sizeBytes: blob.size };
}

/**
 * Open a PDF without touching its metadata (pdf-lib would otherwise stamp its
 * own Producer and dates), with plain messages for locked or broken files.
 */
export async function loadPdf(bytes: ArrayBuffer | Uint8Array, name = 'This PDF'): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (err) {
    if (err instanceof Error && /encrypted/i.test(err.message)) {
      throw new EngineError('INVALID_OPTIONS', `${name} is password protected. Unlock it first.`);
    }
    throw new EngineError('FILE_CORRUPT', `${name} could not be read. It may be damaged.`);
  }
}

/** Run `one` for each file, reporting overall progress and honouring cancel. */
export async function eachFile<T>(
  files: File[],
  ctx: ConvertContext,
  one: (file: File, progress: (pct: number) => void) => Promise<T>,
): Promise<T[]> {
  const results: T[] = [];
  for (const [i, file] of files.entries()) {
    if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
    const progress = (pct: number) => ctx.onProgress(Math.round(((i + pct / 100) / files.length) * 100));
    results.push(await one(file, progress));
    progress(100);
  }
  return results;
}

/**
 * Page numbers (0-based) from text like "1-3, 5, 8-". Numbers past the end are
 * dropped; an empty text means every page.
 */
export function parsePageRange(text: string, pageCount: number): number[] {
  const trimmed = text.trim();
  if (!trimmed) return Array.from({ length: pageCount }, (_, i) => i);
  const pages = new Set<number>();
  for (const part of trimmed.split(/[,;]+/)) {
    const token = part.trim();
    if (!token) continue;
    const match = /^(\d+)?\s*(?:(-)\s*(\d+)?)?$/.exec(token);
    if (!match || (!match[1] && !match[3])) {
      throw new EngineError('INVALID_OPTIONS', `"${token}" isn't a page or range. Use something like 1-3, 5.`);
    }
    const from = match[1] ? Number(match[1]) : 1;
    const to = match[2] ? (match[3] ? Number(match[3]) : pageCount) : from;
    for (let p = Math.max(1, Math.min(from, to)); p <= Math.min(pageCount, Math.max(from, to)); p++) pages.add(p - 1);
  }
  if (pages.size === 0) {
    throw new EngineError('INVALID_OPTIONS', `None of those pages exist: this PDF has ${pageCount} page${pageCount === 1 ? '' : 's'}.`);
  }
  return [...pages].sort((a, b) => a - b);
}

/** "#c00" or "cc0000" to a pdf-lib colour; grey if it can't be read. */
export function parseHexColor(text: string, fallback: RGB = rgb(0.5, 0.5, 0.5)): RGB {
  let hex = text.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) hex = [...hex].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return fallback;
  const n = parseInt(hex, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Drop characters a standard PDF font can't write (it only covers Latin-1 and a few more). */
export function encodableText(font: PDFFont, text: string): string {
  const supported = new Set(font.getCharacterSet());
  return [...text].filter((ch) => supported.has(ch.codePointAt(0) ?? 0)).join('');
}

/** The page as the reader sees it: width and height after its /Rotate. */
export function visibleSize(page: PDFPage): { width: number; height: number } {
  return displaySize(page.getRotation().angle, page.getCropBox());
}

/**
 * Draw `text` with its centre at (cx, cy) on the page as the reader sees it
 * (origin bottom left, y up), turned `angle` degrees counter-clockwise. Works on
 * pages with a /Rotate, so the text always reads the right way up.
 */
export function drawCenteredText(
  page: PDFPage,
  text: string,
  options: { font: PDFFont; size: number; cx: number; cy: number; angle?: number; color: RGB; opacity?: number },
): void {
  const { font, size, cx, cy, angle = 0, color, opacity = 1 } = options;
  const width = font.widthOfTextAtSize(text, size);
  const height = font.heightAtSize(size, { descender: false });
  const rad = (angle * Math.PI) / 180;
  // Baseline start, so the middle of the text lands on the centre point.
  const vx = cx - (Math.cos(rad) * width) / 2 + (Math.sin(rad) * height) / 2;
  const vy = cy - (Math.sin(rad) * width) / 2 - (Math.cos(rad) * height) / 2;
  const rotation = page.getRotation().angle;
  const box = page.getCropBox();
  const { width: dw, height: dh } = displaySize(rotation, box);
  const at = displayRectToPdf(rotation, box, { x: vx / dw, y: 1 - vy / dh, w: 0, h: 0 });
  page.drawText(text, {
    x: at.x,
    y: at.y,
    font,
    size,
    color,
    opacity,
    rotate: degrees(at.rotate + angle),
  });
}

/** Draw an image `width` × `height` (points, as the page is shown) centred on (cx, cy), turned `angle` degrees. */
export function drawCenteredImage(
  page: PDFPage,
  image: PDFImage,
  options: { width: number; height: number; cx: number; cy: number; angle?: number; opacity?: number },
): void {
  const { width, height, cx, cy, angle = 0, opacity = 1 } = options;
  const rad = (angle * Math.PI) / 180;
  // Bottom-left corner, so the middle of the image lands on the centre point.
  const vx = cx - (Math.cos(rad) * width) / 2 + (Math.sin(rad) * height) / 2;
  const vy = cy - (Math.sin(rad) * width) / 2 - (Math.cos(rad) * height) / 2;
  const rotation = page.getRotation().angle;
  const box = page.getCropBox();
  const { width: dw, height: dh } = displaySize(rotation, box);
  const at = displayRectToPdf(rotation, box, { x: vx / dw, y: 1 - vy / dh, w: 0, h: 0 });
  page.drawImage(image, { x: at.x, y: at.y, width, height, opacity, rotate: degrees(at.rotate + angle) });
}
