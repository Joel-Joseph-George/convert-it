import type { LucideIcon } from 'lucide-react';
import { AtSign, BookOpen, Captions, BookPlus, Braces, Diff, Eraser, FileCode, FileDiff, FileType, FileJson, Layers, NotebookPen, Sheet, TableProperties, TextSearch, UserX } from 'lucide-react';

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
  'word-to-text': FileType,
  'csv-cleaner': TableProperties,
  'merge-split-sheets': Layers,
  'json-diff': FileDiff,
  'find-replace': TextSearch,
  'markdown-editor': NotebookPen,
  'text-redactor': UserX,
  'text-extract': AtSign,
  'subtitle-converter': Captions,
};
