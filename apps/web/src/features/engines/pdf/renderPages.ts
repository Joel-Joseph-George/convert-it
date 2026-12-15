import type * as PdfJs from 'pdfjs-dist';
import { EngineError } from '../types';
import { fitScale } from '../image/limits';

/** Rendering PDF pages to pictures with pdf.js, for PDF to Images and PDF to PowerPoint. */

/** Most pixels in one rendered page: a poster-sized page at 300 DPI is scaled down to this. */
export const MAX_PAGE_PIXELS = 40_000_000;

export type PageImageType = 'image/png' | 'image/jpeg' | 'image/webp';

/** Open a PDF with pdf.js (worker served from /vendor), with plain messages for locked or broken files. */
export async function openPdfJs(bytes: ArrayBuffer, name: string): Promise<PdfJs.PDFDocumentLoadingTask & { pdf: PdfJs.PDFDocumentProxy }> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = `${__VENDOR__.pdfjs}/pdf.worker.min.mjs`;
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes) });
  try {
    const pdf = await task.promise;
    return Object.assign(task, { pdf });
  } catch (err) {
    void task.destroy();
    if (err instanceof Error && err.name === 'PasswordException') {
      throw new EngineError('INVALID_OPTIONS', `${name} is password protected. Unlock it first with Unlock PDF.`);
    }
    throw new EngineError('FILE_CORRUPT', `Could not read ${name}. It may be damaged; try Repair PDF.`);
  }
}

/** The scale to render a page at `scale`, reduced if the page would exceed the pixel limit. */
export function cappedScale(widthPt: number, heightPt: number, scale: number, maxPixels = MAX_PAGE_PIXELS): number {
  return scale * fitScale(widthPt * scale, heightPt * scale, 16_384, maxPixels);
}

/** Render one page (as displayed) on white, `scale` pixels per point, capped, and encode it. */
export async function renderPageImage(
  pdf: PdfJs.PDFDocumentProxy,
  pageNumber: number,
  scale: number,
  type: PageImageType,
  quality = 0.92,
): Promise<{ blob: Blob; width: number; height: number }> {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: cappedScale(base.width, base.height, scale) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new EngineError('CONVERSION_FAILED', 'Canvas is unavailable in this browser.');
  // PDF pages are white paper; without this JPGs get a black background.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  try {
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  } finally {
    page.cleanup();
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  const { width, height } = canvas;
  // Free the pixels now rather than when the canvas is collected (matters on phones).
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new EngineError('CONVERSION_FAILED', `Could not encode page ${pageNumber}.`);
  if (blob.type !== type) {
    // Safari can't encode WebP and quietly hands back a PNG.
    throw new EngineError('UNSUPPORTED_FILE_TYPE', 'This browser can’t make WebP images. Choose PNG or JPG instead.');
  }
  return { blob, width, height };
}
