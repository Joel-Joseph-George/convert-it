import type { LucideIcon } from 'lucide-react';
import { Binary, FileArchive, FolderOpen, Fingerprint, QrCode } from 'lucide-react';

/** Icons for this group's tools, keyed by registry id. */
export const ICONS: Record<string, LucideIcon> = {
  'create-zip': FileArchive,
  'extract-zip': FolderOpen,
  'file-hash': Fingerprint,
  'qr-code': QrCode,
  base64: Binary,
};
