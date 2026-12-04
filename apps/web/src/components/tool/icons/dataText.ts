import type { LucideIcon } from 'lucide-react';
import { BookOpen, BookPlus, Braces, Diff, Eraser, FileJson, Sheet } from 'lucide-react';

/** Icons for this group's tools, keyed by registry id. */
export const ICONS: Record<string, LucideIcon> = {
  'json-formatter': Braces,
  'yaml-json': FileJson,
  'text-diff': Diff,
  'text-cleaner': Eraser,
  'data-viewer': Sheet,
  'epub-converter': BookOpen,
  'markdown-to-epub': BookPlus,
};
