import * as pdfjsLib from 'pdfjs-dist';
import { BrowserEngine, ConvertContext, ConvertResult, EngineError } from './types';
import { createZipArchive } from './zipUtil';
import { parsePageRange } from './pdf/common';
import { renderPageImage, type PageImageType } from './pdf/renderPages';

const IMAGE_TYPES: Record<'png' | 'jpg' | 'webp', PageImageType> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

// Configure local worker source for pdfjs-dist (zero third-party CDN requests)
if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `${__VENDOR__.pdfjs}/pdf.worker.min.mjs`;
}

function baseNameOf(file: File): string {
  return file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
}

export const pdfRenderEngine: BrowserEngine = {
  id: 'pdf-render',
  async run(
    files: File[],
    options: Record<string, string | number | boolean>,
    targetFormat: string,
    ctx: ConvertContext
  ): Promise<ConvertResult[]> {
    const results: ConvertResult[] = [];
    const total = files.length;

    for (let i = 0; i < total; i++) {
      if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
      const file = files[i];
      if (!file) continue;

      const baseName = baseNameOf(file);
      let task: pdfjsLib.PDFDocumentLoadingTask | undefined;

      try {
        const buffer = await file.arrayBuffer();
        task = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        const pdf = await task.promise;

        if (targetFormat === 'txt') {
          let fullText = '';
          for (let p = 1; p <= pdf.numPages; p++) {
            const page = await pdf.getPage(p);
            const content = await page.getTextContent();
            const pageText = content.items
              .map((item) => ('str' in item ? (item.str as string) : ''))
              .join(' ');
            fullText += `--- Page ${p} ---\n${pageText}\n\n`;
          }
          const blob = new Blob([fullText], { type: 'text/plain;charset=utf-8' });
          results.push({ filename: `${baseName}.txt`, blob, mime: 'text/plain', sizeBytes: blob.size });
        } else if (targetFormat === 'png' || targetFormat === 'jpg' || targetFormat === 'webp') {
          const dpi = Number(options.dpi) || 150;
          const scale = dpi / 72;
          const mime = IMAGE_TYPES[targetFormat];
          const range = options.pages === 'range' ? String(options.pageRange ?? '') : '';
          if (options.pages === 'range' && !range.trim()) {
            throw new EngineError('INVALID_OPTIONS', 'Type the pages to save, like 1-3, 5.');
          }
          const pages = parsePageRange(range, pdf.numPages).map((i) => i + 1);
          const digits = String(pdf.numPages).length;
          const pageName = (p: number) => `${baseName}_page-${String(p).padStart(digits, '0')}.${targetFormat}`;

          if (pages.length === 1) {
            const only = pages[0] ?? 1;
            const { blob } = await renderPageImage(pdf, only, scale, mime);
            const filename = pdf.numPages === 1 ? `${baseName}.${targetFormat}` : pageName(only);
            results.push({ filename, blob, mime, sizeBytes: blob.size });
          } else {
            const entries = [];
            for (const [n, p] of pages.entries()) {
              if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
              const { blob } = await renderPageImage(pdf, p, scale, mime);
              entries.push({ name: pageName(p), data: blob });
              ctx.onProgress(Math.round(((n + 1) / pages.length) * 95));
            }
            const zip = await createZipArchive(entries);
            results.push({ filename: `${baseName}_pages.zip`, blob: zip, mime: 'application/zip', sizeBytes: zip.size });
          }
        } else {
          throw new EngineError('UNSUPPORTED_FILE_TYPE', `Unsupported output "${targetFormat}" for PDF pages.`);
        }

        ctx.onProgress(Math.round(((i + 1) / total) * 100));
      } catch (err) {
        if (err instanceof EngineError) throw err;
        throw new EngineError('FILE_CORRUPT', `Failed to read PDF ${file.name}: ${(err as Error).message}`);
      } finally {
        // Release the document and its worker-side memory.
        await task?.destroy();
      }
    }

    return results;
  },
};
