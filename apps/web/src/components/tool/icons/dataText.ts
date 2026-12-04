import type { LucideIcon } from 'lucide-react';
import { Braces, Diff, Eraser, FileJson, Sheet } from 'lucide-react';

/** Icons for this group's tools, keyed by registry id. */
export const ICONS: Record<string, LucideIcon> = {
  'json-formatter': Braces,
  'yaml-json': FileJson,
  'text-diff': Diff,
  'text-cleaner': Eraser,
  'data-viewer': Sheet,
};
