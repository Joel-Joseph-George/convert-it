import type { InstantTool } from '../types';

/** Simple-tool loaders for this group, keyed by registry id. */
export const LOADERS: Record<string, () => Promise<InstantTool>> = {
  'json-formatter': async () => (await import('../jsonFormatter')).jsonFormatter,
  'yaml-json': async () => (await import('../yamlJson')).yamlJson,
  'text-diff': async () => (await import('../textDiff')).textDiff,
  'text-cleaner': async () => (await import('../textCleaner')).textCleaner,
  'xml-json': async () => (await import('../xmlJson')).xmlJson,
  'csv-cleaner': async () => (await import('../csvCleaner')).csvCleaner,
  'merge-split-sheets': async () => (await import('../sheetMerge')).sheetMerge,
  'json-diff': async () => (await import('../jsonDiff')).jsonDiff,
  'find-replace': async () => (await import('../findReplace')).findReplaceTool,
  'text-redactor': async () => (await import('../textRedactor')).textRedactor,
  'text-extract': async () => (await import('../textExtract')).textExtract,
  'subtitle-converter': async () => (await import('../subtitleConverter')).subtitleConverter,
};
