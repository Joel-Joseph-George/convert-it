import type { BrowserEngine } from '../types';
import type { CanvasRender } from '../image/pipeline';

/** Engine loaders for this group, keyed by engine id. Each loads on first use. */
export const LOADERS: Record<string, () => Promise<BrowserEngine>> = {
  'image-watermark': async () => (await import('../image/watermark')).watermarkEngine,
  'image-favicon': async () => (await import('../image/favicon')).faviconEngine,
  'image-ico': async () => (await import('../image/favicon')).icoEngine,
  'image-signature': async () => (await import('../image/signature')).signatureEngine,
  'image-solid-background': async () => (await import('../image/solidBackground')).solidBackgroundEngine,
  'image-stitch': async () => (await import('../image/stitch')).stitchEngine,
  'image-split': async () => (await import('../image/split')).splitEngine,
  'image-frame': async () => (await import('../image/frame')).frameEngine,
  'image-gif-maker': async () => (await import('../image/gifMaker')).gifMakerEngine,
  'image-social': async () => (await import('../image/social')).socialEngine,
  'image-filters': async () => (await import('../image/filters')).filtersEngine,
  'image-caption': async () => (await import('../image/caption')).captionEngine,
  'image-beautify': async () => (await import('../image/beautify')).beautifyEngine,
  'image-extend': async () => (await import('../image/extend')).extendEngine,
};

/**
 * Live previews, keyed by tool id: the converter page draws the first queued
 * photo with the current settings (components/tool/LivePreview.tsx).
 */
export const PREVIEWS: Record<string, () => Promise<CanvasRender>> = {
  'photo-filters': async () => (await import('../image/filters')).renderFilters,
  'image-caption': async () => (await import('../image/caption')).renderCaption,
  'screenshot-beautifier': async () => (await import('../image/beautify')).renderBeautify,
  'image-extender': async () => (await import('../image/extend')).renderExtend,
};
