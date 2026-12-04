import type { BrowserEngine } from '../types';

/** Engine loaders for this group, keyed by engine id. Each loads on first use. */
export const LOADERS: Record<string, () => Promise<BrowserEngine>> = {
  'image-watermark': async () => (await import('../image/watermark')).watermarkEngine,
  'image-favicon': async () => (await import('../image/favicon')).faviconEngine,
  'image-ico': async () => (await import('../image/favicon')).icoEngine,
  'image-signature': async () => (await import('../image/signature')).signatureEngine,
};
