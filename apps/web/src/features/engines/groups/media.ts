import type { BrowserEngine } from '../types';

/** Engine loaders for this group, keyed by engine id. Each loads on first use. */
export const LOADERS: Record<string, () => Promise<BrowserEngine>> = {
  'media-trim': async () => (await import('../media/engines')).mediaTrimEngine,
  'media-compress': async () => (await import('../media/engines')).mediaCompressEngine,
};
