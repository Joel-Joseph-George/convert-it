import type { LucideIcon } from 'lucide-react';
import { BookOpen, BookPlus, Braces, Diff, Eraser, FileCode, FileDiff, FileJson, Layers, NotebookPen, Sheet, TableProperties, TextSearch } from 'lucide-react';

/** Icons for this group's tools, keyed by registry id. */
export const ICONS: Record<string, LucideIcon> = {
  'json-formatter': Braces,
  'yaml-json': FileJson,
  'text-diff': Diff,
  'text-cleaner': Eraser,
  'data-viewer': Sheet,
  'epub-converter': BookOpen,
  'markdown-to-epub': BookPlus,
  'xml-json': FileCode,
  'csv-cleaner': TableProperties,
  'merge-split-sheets': Layers,
  'json-diff': FileDiff,
  'find-replace': TextSearch,
  'markdown-editor': NotebookPen,
};
