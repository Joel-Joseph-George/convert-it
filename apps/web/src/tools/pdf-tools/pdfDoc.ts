import * as React from 'react';
import type * as PdfJs from 'pdfjs-dist';
import { openPreview } from '@/tools/pdf-pages/pdfPages';

/** Opening and rendering PDFs with pdf.js for the Fill Form, Crop, Redact and Compare pages. */

export const MAX_PDF_MB = 100;

/**
 * Phones and small tablets: render smaller and fewer pages at once, so a big
 * PDF doesn't run mobile Safari out of memory.
 */
export function lowMemoryDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return window.matchMedia?.('(pointer: coarse)').matches === true || (memory !== undefined && memory <= 4);
}

/** Pixel width to draw an on-screen page at: the space it has, sharp on high-density screens, capped. */
export function stagePixels(maxCssWidth: number): number {
  const css = Math.min(maxCssWidth, typeof window === 'undefined' ? maxCssWidth : window.innerWidth);
  return Math.round(css * Math.min(window.devicePixelRatio || 1, 2));
}

export class PdfOpenError extends Error {}

export interface OpenedPdf {
  file: File;
  bytes: ArrayBuffer;
  pdf: PdfJs.PDFDocumentProxy;
  task: PdfJs.PDFDocumentLoadingTask;
}

export async function openPdf(file: File): Promise<OpenedPdf> {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf')
    throw new PdfOpenError(`${file.name} is not a PDF.`);
  if (file.size > MAX_PDF_MB * 1024 * 1024) throw new PdfOpenError(`${file.name} is larger than ${MAX_PDF_MB} MB.`);
  const bytes = await file.arrayBuffer();
  const task = await openPreview(bytes);
  try {
    const pdf = await task.promise;
    return { file, bytes, pdf, task };
  } catch (err) {
    void task.destroy();
    throw new PdfOpenError(
      err instanceof Error && err.name === 'PasswordException'
        ? `${file.name} is password protected. Unlock it first with Unlock PDF.`
        : `Could not read ${file.name}. It may be damaged.`,
    );
  }
}

/** One PDF at a time: opening a new one closes the last, and it is closed when the page goes. */
export function useOpenedPdf(): {
  doc: OpenedPdf | null;
  loading: boolean;
  error: string | null;
  setError: (message: string | null) => void;
  open: (file: File) => Promise<OpenedPdf | null>;
  close: () => void;
} {
  const [doc, setDoc] = React.useState<OpenedPdf | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const current = React.useRef<OpenedPdf | null>(null);

  React.useEffect(
    () => () => {
      void current.current?.task.destroy();
    },
    [],
  );

  const open = React.useCallback(async (file: File): Promise<OpenedPdf | null> => {
    setLoading(true);
    setError(null);
    try {
      const next = await openPdf(file);
      void current.current?.task.destroy();
      current.current = next;
      setDoc(next);
      return next;
    } catch (err) {
      setError(err instanceof PdfOpenError ? err.message : `Could not read ${file.name}.`);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const close = React.useCallback(() => {
    void current.current?.task.destroy();
    current.current = null;
    setDoc(null);
    setError(null);
  }, []);

  return { doc, loading, error, setError, open, close };
}

/** Render a page (as displayed, with its own rotation) at `scale` pixels per point, on white. */
export async function renderAtScale(
  pdf: PdfJs.PDFDocumentProxy,
  pageNumber: number,
  scale: number,
): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  page.cleanup();
  return canvas;
}

/** Render a page `width` pixels wide. */
export async function renderAtWidth(
  pdf: PdfJs.PDFDocumentProxy,
  pageNumber: number,
  width: number,
): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  return renderAtScale(pdf, pageNumber, width / base.width);
}

export async function canvasBytes(
  canvas: HTMLCanvasElement,
  type: 'image/jpeg' | 'image/png',
  quality = 0.92,
): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob) throw new Error('Could not encode the page image.');
  return new Uint8Array(await blob.arrayBuffer());
}

export function pdfBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes.slice().buffer], { type: 'application/pdf' });
}

/** The text of each page, with line breaks where pdf.js reports the end of a line. */
export async function pageTexts(pdf: PdfJs.PDFDocumentProxy, maxPages = pdf.numPages): Promise<string[]> {
  const out: string[] = [];
  for (let p = 1; p <= Math.min(maxPages, pdf.numPages); p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    let text = '';
    for (const item of content.items) {
      if (!('str' in item)) continue;
      text += item.str + (item.hasEOL ? '\n' : '');
    }
    out.push(text.replace(/[ \t]+\n/g, '\n').trim());
    page.cleanup();
  }
  return out;
}
