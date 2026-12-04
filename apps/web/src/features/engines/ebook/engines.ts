import { createZipArchive } from '../zipUtil';
import { EngineError, type BrowserEngine, type ConvertResult } from '../types';

/** EPUB converter (EPUB to Markdown, HTML or PDF) and Markdown to EPUB. */

function baseNameOf(file: File): string {
  return file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
}

function result(blob: Blob, filename: string): ConvertResult {
  return { filename, blob, mime: blob.type, sizeBytes: blob.size };
}

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
}

export const epubEngine: BrowserEngine = {
  id: 'epub',
  async run(files, options, targetFormat, ctx) {
    const { readEpub, bookToHtml, bookToMarkdown, bookBodyEmbedded } = await import('./epub');
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx.signal);
      const book = readEpub(new Uint8Array(await file.arrayBuffer()));
      const base = baseNameOf(file);
      const step = (f: number) => ctx.onProgress(Math.round(((i + f) / files.length) * 100));
      step(0.2);
      if (targetFormat === 'html') {
        results.push(result(new Blob([bookToHtml(book)], { type: 'text/html' }), `${base}.html`));
      } else if (targetFormat === 'pdf') {
        const { htmlToPdf, sanitizeHtml } = await import('../pdf/markdownPdf');
        const bytes = await htmlToPdf(
          sanitizeHtml(bookBodyEmbedded(book)),
          {
            paper: options.paper === 'letter' ? 'letter' : 'a4',
            face: options.font === 'sans' ? 'sans' : 'serif',
            title: book.title,
            author: book.author,
          },
          (f) => step(0.2 + f * 0.8),
          ctx.signal,
        );
        results.push(result(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${base}.pdf`));
      } else {
        const markdown = bookToMarkdown(book);
        if (book.images.size === 0) {
          results.push(result(new Blob([markdown], { type: 'text/markdown' }), `${base}.md`));
        } else {
          // The pictures go next to the .md file, where its image links point.
          const zip = await createZipArchive([
            { name: `${base}.md`, data: markdown },
            ...[...book.images].map(([name, image]) => ({ name, data: image.bytes })),
          ]);
          results.push(result(zip, `${base}_markdown.zip`));
        }
      }
      step(1);
    }
    return results;
  },
};

export const markdownEpubEngine: BrowserEngine = {
  id: 'markdown-epub',
  async run(files, options, _format, ctx) {
    const { htmlToEpub } = await import('./epub');
    const { markdownToSafeHtml } = await import('../pdf/markdownPdf');
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx.signal);
      const markdown = await file.text();
      if (!markdown.trim()) throw new EngineError('CONVERSION_FAILED', `"${file.name}" is empty.`);
      const html = markdownToSafeHtml(markdown);
      const firstHeading = /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim();
      const title = String(options.title ?? '').trim() || firstHeading || baseNameOf(file);
      const bytes = htmlToEpub(html, {
        title,
        author: String(options.author ?? '').trim() || undefined,
        language: String(options.language ?? 'en').trim() || 'en',
      });
      results.push(result(new Blob([bytes as BlobPart], { type: 'application/epub+zip' }), `${baseNameOf(file)}.epub`));
      ctx.onProgress(Math.round(((i + 1) / files.length) * 100));
    }
    return results;
  },
};
