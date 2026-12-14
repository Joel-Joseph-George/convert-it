import type { BrowserEngine } from '../types';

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
};
