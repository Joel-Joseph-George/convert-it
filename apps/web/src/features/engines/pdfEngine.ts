import * as pdfjsLib from 'pdfjs-dist';
import { BrowserEngine, ConvertContext, ConvertResult, EngineError } from './types';
import { createZipArchive } from './zipUtil';

// Configure local worker source for pdfjs-dist (zero third-party CDN requests)
if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `${__VENDOR__.pdfjs}/pdf.worker.min.mjs`;
}

function baseNameOf(file: File): string {
  return file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
}

async function renderPageImage(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  scale: number,
  format: 'png' | 'jpg'
): Promise<Blob> {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx2d = canvas.getContext('2d');
  if (!ctx2d) throw new EngineError('CONVERSION_FAILED', 'Canvas is unavailable in this browser.');
  // PDF pages are white paper; without this JPGs get a black background.
  ctx2d.fillStyle = '#ffffff';
  ctx2d.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx2d, viewport }).promise;
  page.cleanup();
  const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, mime, 0.92));
  if (!blob) throw new EngineError('CONVERSION_FAILED', `Could not encode page ${pageNumber}.`);
  return blob;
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
        } else if (targetFormat === 'png' || targetFormat === 'jpg') {
          const dpi = Number(options.dpi) || 150;
          const scale = dpi / 72;
          const mime = targetFormat === 'jpg' ? 'image/jpeg' : 'image/png';

          if (pdf.numPages === 1) {
            const blob = await renderPageImage(pdf, 1, scale, targetFormat);
            results.push({ filename: `${baseName}.${targetFormat}`, blob, mime, sizeBytes: blob.size });
          } else {
            const entries = [];
            for (let p = 1; p <= pdf.numPages; p++) {
              if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
              const blob = await renderPageImage(pdf, p, scale, targetFormat);
              entries.push({
                name: `${baseName}_page-${String(p).padStart(String(pdf.numPages).length, '0')}.${targetFormat}`,
                data: new Uint8Array(await blob.arrayBuffer()),
              });
              ctx.onProgress(Math.round((p / pdf.numPages) * 95));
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
