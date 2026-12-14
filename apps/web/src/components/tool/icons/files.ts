import type { LucideIcon } from 'lucide-react';
import { Binary, Clock, FileArchive, FileLock, FileQuestion, FolderOpen, Fingerprint, KeyRound, Link2, QrCode, ScanQrCode, Ticket } from 'lucide-react';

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
};
