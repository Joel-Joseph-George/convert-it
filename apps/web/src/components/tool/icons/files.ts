import type { LucideIcon } from 'lucide-react';
import { Barcode, Binary, Clock, FileArchive, FileLock, FilePen, FileQuestion, FolderOpen, Fingerprint, KeyRound, Link2, Palette, Presentation, QrCode, ScanQrCode, Ticket } from 'lucide-react';

/** Icons for this group's tools, keyed by registry id. */
export const ICONS: Record<string, LucideIcon> = {
  'create-zip': FileArchive,
  'extract-zip': FolderOpen,
  'file-hash': Fingerprint,
  'qr-code': QrCode,
  base64: Binary,
  'encrypt-file': FileLock,
  'file-type': FileQuestion,
  'qr-scanner': ScanQrCode,
  'password-generator': KeyRound,
  'url-encode': Link2,
  'jwt-decoder': Ticket,
  'timestamp-converter': Clock,
  'batch-rename': FilePen,
  'barcode-generator': Barcode,
  'color-converter': Palette,
  'word-to-powerpoint': Presentation,
};
