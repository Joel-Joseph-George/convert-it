import type { InstantTool } from '../types';

/** Simple-tool loaders for this group, keyed by registry id. */
export const LOADERS: Record<string, () => Promise<InstantTool>> = {
  'pdf-metadata': async () => (await import('../pdfMetadata')).pdfMetadata,
  'interleave-scans': async () => (await import('../interleaveScans')).interleaveScans,
};
