import type { BrowserEngine, ConvertResult } from '../types';
import { EngineError } from '../types';
import { createZipArchive } from '../zipUtil';
import { baseNameOf, eachFile, pdfResult, type Options } from './common';
import { COLORS, type WatermarkPosition } from './watermark';
import type { NumberFormat, NumberPosition } from './pageNumbers';
import type { DateStyle, Slot } from './headerFooter';
import type { NupOrder, Orientation, PaperName, PerSheet } from './layout';
import type { PaperSize, TypeFace } from './markdownPdf';
import type { ModifyPermission, PrintPermission } from '../pdfSecurity';
import type { SlideSize } from './toPptx';

/**
 * Browser engines for Add Watermark, Add Page Numbers, Header & Footer, Flatten
 * PDF Form, Extract PDF Images, Markdown/Text/HTML to PDF, Resize Pages, N-up,
 * Change PDF Password, Repair PDF and PDF to PowerPoint.
 */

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

const SLOT_OPTIONS: Record<Slot, string> = {
  'top-left': 'headerLeft',
  'top-center': 'headerCenter',
  'top-right': 'headerRight',
  'bottom-left': 'footerLeft',
  'bottom-center': 'footerCenter',
  'bottom-right': 'footerRight',
};

export const pdfHeaderFooterEngine: BrowserEngine = {
  id: 'pdf-header-footer',
  run(files, options: Options, _format, ctx) {
    const slots = Object.fromEntries(
      Object.entries(SLOT_OPTIONS).map(([slot, id]) => [slot, String(options[id] ?? '')]),
    ) as Record<Slot, string>;
    if (Object.values(slots).every((t) => !t.trim())) {
      return Promise.reject(new EngineError('INVALID_OPTIONS', 'Type something in at least one header or footer box.'));
    }
    const dateStyle = pick<DateStyle>(options.dateFormat, ['iso', 'long', 'us'], 'iso');
    return eachFile(files, ctx, async (file) => {
      const { addHeaderFooter, formatDate } = await import('./headerFooter');
      const bytes = await addHeaderFooter(
        await file.arrayBuffer(),
        {
          slots,
          fontSize: num(options.fontSize, 10),
          margin: num(options.margin, 28),
          start: num(options.start, 1),
          skipFirst: options.skipFirst === true,
          fileName: file.name,
          date: formatDate(new Date(), dateStyle),
        },
        `"${file.name}"`,
      );
      return pdfResult(bytes, `${baseNameOf(file)}_header-footer.pdf`);
    });
  },
};

function paperOf(options: Options): PaperSize {
  return pick<PaperSize>(options.paper, ['a4', 'letter', 'a5', 'legal'], 'a4');
}

/** Margin choices for typeset documents, in CSS pixels (96 per inch). */
const TYPESET_MARGINS: Record<string, number> = { narrow: 36, normal: 72, wide: 108 };

export const textPdfEngine: BrowserEngine = {
  id: 'text-pdf',
  run(files, options: Options, _format, ctx) {
    const face = pick<TypeFace>(options.font, ['sans', 'serif', 'mono'], 'mono');
    const margin = TYPESET_MARGINS[String(options.margins)] ?? 72;
    return eachFile(files, ctx, async (file, progress) => {
      const text = await file.text();
      if (!text.trim()) throw new EngineError('CONVERSION_FAILED', `"${file.name}" is empty.`);
      const [{ htmlToPdf }, { textToHtml, plainTextCss }] = await Promise.all([import('./markdownPdf'), import('./textPdf')]);
      const bytes = await htmlToPdf(
        textToHtml(text),
        { paper: paperOf(options), face, margin, title: baseNameOf(file), extraCss: plainTextCss(num(options.fontSize, 11)) },
        (f) => progress(f * 100),
        ctx.signal,
      );
      return pdfResult(bytes, `${baseNameOf(file)}.pdf`);
    });
  },
};

export const htmlPdfEngine: BrowserEngine = {
  id: 'html-pdf',
  run(files, options: Options, _format, ctx) {
    const face = pick<TypeFace>(options.font, ['sans', 'serif', 'mono'], 'sans');
    const margin = TYPESET_MARGINS[String(options.margins)] ?? 72;
    return eachFile(files, ctx, async (file, progress) => {
      const [{ htmlToPdf, sanitizeHtml }, { htmlBody }] = await Promise.all([import('./markdownPdf'), import('./textPdf')]);
      const { body, title } = htmlBody(await file.text());
      const safe = sanitizeHtml(body);
      if (!new DOMParser().parseFromString(safe, 'text/html').body.textContent?.trim() && !/<img/i.test(safe)) {
        throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no text to put in a PDF.`);
      }
      const bytes = await htmlToPdf(safe, { paper: paperOf(options), face, margin, title }, (f) => progress(f * 100), ctx.signal);
      return pdfResult(bytes, `${baseNameOf(file)}.pdf`);
    });
  },
};

const PAPERS: PaperName[] = ['a4', 'letter', 'a5', 'a3', 'legal', 'tabloid'];

export const pdfResizeEngine: BrowserEngine = {
  id: 'pdf-resize',
  run(files, options: Options, _format, ctx) {
    const settings = {
      mode: options.mode === 'margin' ? ('margin' as const) : ('paper' as const),
      paper: pick<PaperName>(options.paper, PAPERS, 'a4'),
      orientation: pick<Orientation>(options.orientation, ['auto', 'portrait', 'landscape'], 'auto'),
      // The option is in millimetres; PDF units are points.
      margin: (num(options.margin, options.mode === 'margin' ? 10 : 0) * 72) / 25.4,
    };
    return eachFile(files, ctx, async (file) => {
      const { resizePages } = await import('./layout');
      const bytes = await resizePages(await file.arrayBuffer(), settings, `"${file.name}"`);
      return pdfResult(bytes, `${baseNameOf(file)}_${settings.mode === 'margin' ? 'margins' : settings.paper}.pdf`);
    });
  },
};

export const pdfNupEngine: BrowserEngine = {
  id: 'pdf-nup',
  run(files, options: Options, _format, ctx) {
    const perSheet = Number(options.perSheet) as PerSheet;
    const settings = {
      perSheet: ([2, 4, 6, 9] as const).includes(perSheet) ? perSheet : (4 as PerSheet),
      order: pick<NupOrder>(options.order, ['across', 'down'], 'across'),
      paper: pick<PaperName | 'auto'>(options.paper, ['auto', ...PAPERS], 'auto'),
      gap: (num(options.gap, 4) * 72) / 25.4,
      margin: (num(options.margin, 5) * 72) / 25.4,
      border: options.border === true,
    };
    return eachFile(files, ctx, async (file) => {
      const { nUp } = await import('./layout');
      const bytes = await nUp(await file.arrayBuffer(), settings, `"${file.name}"`);
      return pdfResult(bytes, `${baseNameOf(file)}_${settings.perSheet}-up.pdf`);
    });
  },
};

export const pdfPermissionsEngine: BrowserEngine = {
  id: 'pdf-permissions',
  run(files, options: Options, _format, ctx) {
    const settings = {
      currentPassword: String(options.currentPassword ?? ''),
      newPassword: String(options.newPassword ?? ''),
      ownerPassword: String(options.ownerPassword ?? ''),
      print: pick<PrintPermission>(options.print, ['full', 'low', 'none'], 'full'),
      copy: options.copy !== false,
      modify: pick<ModifyPermission>(options.modify, ['all', 'annotate', 'form', 'none'], 'all'),
    };
    return eachFile(files, ctx, async (file) => {
      const { changePdfSecurity, isUnrestricted } = await import('../pdfSecurity');
      const bytes = await changePdfSecurity(new Uint8Array(await file.arrayBuffer()), settings);
      return pdfResult(bytes, `${baseNameOf(file)}_${isUnrestricted(settings) ? 'unlocked' : 'secured'}.pdf`);
    });
  },
};

export const pdfRepairEngine: BrowserEngine = {
  id: 'pdf-repair',
  run(files, _options: Options, _format, ctx) {
    return eachFile(files, ctx, async (file) => {
      const { repairPdf } = await import('./repair');
      const { bytes } = await repairPdf(new Uint8Array(await file.arrayBuffer()), `"${file.name}"`);
      return pdfResult(bytes, `${baseNameOf(file)}_repaired.pdf`);
    });
  },
};

const PPTX_QUALITY: Record<string, number> = { standard: 110, high: 160, best: 220 };

export const pdfPptxEngine: BrowserEngine = {
  id: 'pdf-pptx',
  run(files, options: Options, _format, ctx) {
    const size = pick<SlideSize>(options.slideSize, ['page', 'wide', 'standard'], 'page');
    const dpi = PPTX_QUALITY[String(options.quality)] ?? 110;
    const range = options.pages === 'range' ? String(options.pageRange ?? '') : '';
    if (options.pages === 'range' && !range.trim()) {
      return Promise.reject(new EngineError('INVALID_OPTIONS', 'Type the pages to convert, like 1-3, 5.'));
    }
    return eachFile(files, ctx, async (file, progress) => {
      const { openPdfJs, renderPageImage } = await import('./renderPages');
      const { buildPptx, slideInches, MAX_PPTX_PAGES } = await import('./toPptx');
      const { parsePageRange } = await import('./common');
      const task = await openPdfJs(await file.arrayBuffer(), `"${file.name}"`);
      try {
        const { pdf } = task;
        const indices = parsePageRange(range, pdf.numPages);
        if (indices.length > MAX_PPTX_PAGES) {
          throw new EngineError(
            'INVALID_OPTIONS',
            `"${file.name}" has ${indices.length} pages to convert; up to ${MAX_PPTX_PAGES} fit in one presentation. Choose some pages.`,
          );
        }
        const first = (await pdf.getPage((indices[0] ?? 0) + 1)).getViewport({ scale: 1 });
        const slide = slideInches(size, { width: first.width, height: first.height });
        const pictures = [];
        for (const [n, index] of indices.entries()) {
          if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
          const { blob, width, height } = await renderPageImage(pdf, index + 1, dpi / 72, 'image/jpeg', 0.88);
          pictures.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width, height });
          progress(Math.round(((n + 1) / indices.length) * 90));
        }
        const bytes = await buildPptx(pictures, slide, baseNameOf(file));
        const mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
        const blob = new Blob([bytes.slice().buffer], { type: mime });
        return { filename: `${baseNameOf(file)}.pptx`, blob, mime, sizeBytes: blob.size };
      } finally {
        void task.destroy();
      }
    });
  },
};
