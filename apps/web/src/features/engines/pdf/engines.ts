import type { BrowserEngine, ConvertResult } from '../types';
import { EngineError } from '../types';
import { createZipArchive } from '../zipUtil';
import { baseNameOf, eachFile, pdfResult, type Options } from './common';
import { COLORS, type WatermarkPosition } from './watermark';
import type { NumberFormat, NumberPosition } from './pageNumbers';

/** Browser engines for Add Watermark, Add Page Numbers, Flatten PDF Form, Extract PDF Images and Markdown to PDF. */

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function num(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export const pdfWatermarkEngine: BrowserEngine = {
  id: 'pdf-watermark',
  run(files, options: Options, _format, ctx) {
    const colorChoice = String(options.color ?? 'grey');
    const color = colorChoice === 'custom' ? String(options.customColor ?? '') : (COLORS[colorChoice] ?? '#808080');
    const settings = {
      text: String(options.text ?? ''),
      fontSize: num(options.fontSize, 48),
      opacity: num(options.opacity, 30) / 100,
      color,
      angle: num(options.angle, 45),
      position: pick<WatermarkPosition>(
        options.position,
        ['center', 'diagonal', 'tiled', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
        'diagonal',
      ),
      pages: options.pages === 'range' ? String(options.pageRange ?? '') : '',
      logoScale: num(options.logoScale, 30),
    };
    const useLogo = options.mark === 'logo';
    if (options.pages === 'range' && !settings.pages.trim()) {
      return Promise.reject(new EngineError('INVALID_OPTIONS', 'Type the pages to watermark, like 1-3, 5.'));
    }
    let logo: Promise<{ bytes: Uint8Array; kind: 'png' | 'jpg' }> | undefined;
    return eachFile(files, ctx, async (file) => {
      const { addWatermark } = await import('./watermark');
      if (useLogo) {
        const { logoForPdf } = await import('../logoImage');
        logo ??= logoForPdf(options.logo);
      }
      const withLogo = useLogo ? { ...settings, logo: await logo } : settings;
      return pdfResult(await addWatermark(await file.arrayBuffer(), withLogo, `"${file.name}"`), `${baseNameOf(file)}_watermarked.pdf`);
    });
  },
};

export const pdfPageNumbersEngine: BrowserEngine = {
  id: 'pdf-page-numbers',
  run(files, options: Options, _format, ctx) {
    const settings = {
      position: pick<NumberPosition>(
        options.position,
        ['bottom-center', 'bottom-left', 'bottom-right', 'top-center', 'top-left', 'top-right'],
        'bottom-center',
      ),
      format: pick<NumberFormat>(options.format, ['n', 'page-n', 'n-of-total', 'page-n-of-total'], 'n'),
      start: num(options.start, 1),
      fontSize: num(options.fontSize, 11),
      margin: num(options.margin, 28),
      skipFirst: options.skipFirst === true,
    };
    return eachFile(files, ctx, async (file) => {
      const { addPageNumbers } = await import('./pageNumbers');
      return pdfResult(await addPageNumbers(await file.arrayBuffer(), settings, `"${file.name}"`), `${baseNameOf(file)}_numbered.pdf`);
    });
  },
};

export const pdfFlattenEngine: BrowserEngine = {
  id: 'pdf-flatten',
  run(files, _options, _format, ctx) {
    return eachFile(files, ctx, async (file) => {
      const { flattenForm } = await import('./flatten');
      const { bytes } = await flattenForm(await file.arrayBuffer(), `"${file.name}"`);
      return pdfResult(bytes, `${baseNameOf(file)}_flattened.pdf`);
    });
  },
};

const IMAGE_MIME = { jpg: 'image/jpeg', jp2: 'image/jp2', png: 'image/png' } as const;

export const pdfExtractImagesEngine: BrowserEngine = {
  id: 'pdf-extract-images',
  run(files, _options, _format, ctx) {
    return eachFile(files, ctx, async (file): Promise<ConvertResult> => {
      const { extractImages } = await import('./extractImages');
      const { images, skipped } = await extractImages(await file.arrayBuffer(), `"${file.name}"`);
      const base = baseNameOf(file);
      if (images.length === 0) {
        throw new EngineError(
          'NO_IMAGES',
          skipped > 0
            ? `"${file.name}" has ${skipped} image${skipped === 1 ? '' : 's'}, but in a format this tool can't save (such as scanned fax images).`
            : `"${file.name}" has no embedded images.`,
        );
      }
      const pad = String(images.length).length;
      const named = images.map((img, i) => ({
        name: `${base}_page-${img.page}_image-${String(i + 1).padStart(pad, '0')}.${img.ext}`,
        img,
      }));
      if (named.length === 1 && named[0]) {
        const { name, img } = named[0];
        const blob = new Blob([img.data.slice().buffer], { type: IMAGE_MIME[img.ext] });
        return { filename: name, blob, mime: IMAGE_MIME[img.ext], sizeBytes: blob.size };
      }
      const zip = await createZipArchive(named.map(({ name, img }) => ({ name, data: img.data })));
      return { filename: `${base}_images.zip`, blob: zip, mime: 'application/zip', sizeBytes: zip.size };
    });
  },
};

export const markdownPdfEngine: BrowserEngine = {
  id: 'markdown-pdf',
  run(files, options: Options, _format, ctx) {
    const paper = options.paper === 'letter' ? 'letter' : 'a4';
    const face = options.font === 'serif' ? 'serif' : 'sans';
    return eachFile(files, ctx, async (file, progress) => {
      const { markdownToPdf } = await import('./markdownPdf');
      const bytes = await markdownToPdf(await file.text(), { paper, face }, (f) => progress(f * 100), ctx.signal);
      return pdfResult(bytes, `${baseNameOf(file)}.pdf`);
    });
  },
};
