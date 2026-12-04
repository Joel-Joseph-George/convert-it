import type { LucideIcon } from 'lucide-react';
import { FileCog, FileType, Images, Layers, ListOrdered, Stamp } from 'lucide-react';

/** Icons for this group's tools, keyed by registry id. */
export const ICONS: Record<string, LucideIcon> = {
  'add-watermark': Stamp,
  'add-page-numbers': ListOrdered,
  'flatten-pdf': Layers,
  'pdf-metadata': FileCog,
  'extract-pdf-images': Images,
  'markdown-to-pdf': FileType,
};
