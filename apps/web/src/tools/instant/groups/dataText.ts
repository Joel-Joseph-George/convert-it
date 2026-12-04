import type { InstantTool } from '../types';

/** Simple-tool loaders for this group, keyed by registry id. */
export const LOADERS: Record<string, () => Promise<InstantTool>> = {
  'json-formatter': async () => (await import('../jsonFormatter')).jsonFormatter,
  'yaml-json': async () => (await import('../yamlJson')).yamlJson,
  'text-diff': async () => (await import('../textDiff')).textDiff,
  'text-cleaner': async () => (await import('../textCleaner')).textCleaner,
};
