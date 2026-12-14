import {
  AudioLines,
  CaseSensitive,
  Crop,
  Eraser,
  File,
  FileArchive,
  FileCode,
  FileDown,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileType,
  Film,
  Hash,
  Image as ImageIcon,
  ImageDown,
  Images,
  LayoutGrid,
  Lock,
  LockOpen,
  MessagesSquare,
  Minimize2,
  Music,
  PenLine,
  Presentation,
  Scaling,
  ScanText,
  ShieldOff,
  Table,
  Type,
  UserSquare,
  Video,
  Wrench,
  SquarePlay,
  type LucideIcon,
} from 'lucide-react';
import type { Category, ToolDefinition } from '@/features/registry/types';
import { GROUP_ICONS } from './icons';

const BY_TOOL: Record<string, LucideIcon> = {
  'image-editor': Crop,
  'image-convert': ImageIcon,
  'image-compress': ImageDown,
  'heic-to-jpg': FileImage,
  'svg-to-png': FileImage,
  'image-resize': Scaling,
  'remove-background': Eraser,
  'remove-metadata': ShieldOff,
  'audio-convert': Music,
  'video-convert': Video,
  youtube: SquarePlay,
  'video-to-gif': Film,
  'video-to-audio': AudioLines,
  'excel-to-csv': FileSpreadsheet,
  'csv-to-excel': FileSpreadsheet,
  'json-to-csv': FileJson,
  'csv-to-json': FileJson,
  'excel-to-json': FileJson,
  'json-to-excel': FileSpreadsheet,
  'pdf-editor': LayoutGrid,
  'pdf-to-images': Images,
  'pdf-to-text': FileText,
  'compress-pdf': FileDown,
  'ocr-pdf': ScanText,
  'sign-pdf': PenLine,
  'protect-pdf': Lock,
  'unlock-pdf': LockOpen,
  'markdown-to-html': FileCode,
  'html-to-markdown': FileCode,
  'word-to-pdf': FileType,
  'powerpoint-to-pdf': Presentation,
  'excel-to-pdf': Table,
  'pdf-to-word': FileText,
  'pdf-to-excel': FileSpreadsheet,
  'chat-pdf': MessagesSquare,
  'word-counter': Hash,
  'case-converter': CaseSensitive,
  ...GROUP_ICONS,
};

export function toolIcon(id: string): LucideIcon {
  return BY_TOOL[id] ?? File;
}

/** Icons for the image editor's quick starts. */
export const EDITOR_INTENT_ICONS: Record<string, LucideIcon> = {
  passport: UserSquare,
  crop: Crop,
  resize: Scaling,
  compress: Minimize2,
};

export const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  pdf: FileText,
  image: ImageIcon,
  media: Film,
  documents: FileType,
  data: Table,
  text: Type,
  files: FileArchive,
  utilities: Wrench,
};

/** The tool's own icon, or its category's when it has none. */
export function iconForTool(tool: ToolDefinition): LucideIcon {
  return BY_TOOL[tool.id] ?? CATEGORY_ICONS[tool.category];
}
