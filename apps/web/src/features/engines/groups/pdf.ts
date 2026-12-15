import type { BrowserEngine } from '../types';

/** Engine loaders for this group, keyed by engine id. Each loads on first use. */
export const LOADERS: Record<string, () => Promise<BrowserEngine>> = {
  'pdf-watermark': async () => (await import('../pdf/engines')).pdfWatermarkEngine,
  'pdf-page-numbers': async () => (await import('../pdf/engines')).pdfPageNumbersEngine,
  'pdf-flatten': async () => (await import('../pdf/engines')).pdfFlattenEngine,
  'pdf-extract-images': async () => (await import('../pdf/engines')).pdfExtractImagesEngine,
  'markdown-pdf': async () => (await import('../pdf/engines')).markdownPdfEngine,
  'pdf-header-footer': async () => (await import('../pdf/engines')).pdfHeaderFooterEngine,
  'text-pdf': async () => (await import('../pdf/engines')).textPdfEngine,
  'html-pdf': async () => (await import('../pdf/engines')).htmlPdfEngine,
  'pdf-resize': async () => (await import('../pdf/engines')).pdfResizeEngine,
  'pdf-nup': async () => (await import('../pdf/engines')).pdfNupEngine,
  'pdf-permissions': async () => (await import('../pdf/engines')).pdfPermissionsEngine,
  'pdf-repair': async () => (await import('../pdf/engines')).pdfRepairEngine,
  'pdf-pptx': async () => (await import('../pdf/engines')).pdfPptxEngine,
};
