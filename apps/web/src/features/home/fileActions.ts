import { TOOLS } from '@/features/registry/tools';
import type { ToolDefinition } from '@/features/registry/types';
import { CUSTOM_PAGE_TOOLS } from '@/features/workflows/conversion';
import { useQueueStore } from '@/features/queue/queueStore';
import { setEditorHandoff, type EditorIntent } from '@/tools/image-editor/handoff';
import { setPdfEditorHandoff, setSignPdfHandoff } from '@/tools/pdf-pages/handoff';
import { setInstantHandoff } from '@/tools/instant/handoff';

/** What the home page thinks a set of dropped files is. */
export type FileKind = 'pdf' | 'image' | 'video' | 'audio' | 'document' | 'spreadsheet' | 'data' | 'text' | 'mixed' | 'other';

const KIND_BY_EXT: Record<string, FileKind> = {
  pdf: 'pdf',
  jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', heic: 'image', heif: 'image', avif: 'image', gif: 'image', bmp: 'image', svg: 'image',
  mp4: 'video', webm: 'video', mov: 'video', mkv: 'video', avi: 'video', m4v: 'video',
  mp3: 'audio', wav: 'audio', aac: 'audio', flac: 'audio', m4a: 'audio', ogg: 'audio', opus: 'audio',
  doc: 'document', docx: 'document', ppt: 'document', pptx: 'document', odt: 'document',
  xls: 'spreadsheet', xlsx: 'spreadsheet', ods: 'spreadsheet', csv: 'spreadsheet',
  json: 'data', xml: 'data', yaml: 'data', yml: 'data',
  md: 'text', markdown: 'text', html: 'text', htm: 'text', txt: 'text',
};

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

export function kindOf(file: File): FileKind {
  const byExt = KIND_BY_EXT[extensionOf(file.name)];
  if (byExt) return byExt;
  const type = file.type;
  if (type === 'application/pdf') return 'pdf';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  if (type.startsWith('text/')) return 'text';
  return 'other';
}

export function kindOfAll(files: File[]): FileKind {
  const kinds = new Set(files.map(kindOf));
  const [only] = kinds;
  return kinds.size === 1 && only ? only : 'mixed';
}

/** One suggested thing to do with the dropped files. */
export interface FileAction {
  key: string;
  toolId: string;
  title: string;
  detail: string;
  /** For the image editor: which panel to open on. */
  intent?: EditorIntent;
}

/** Short, task-shaped wording for the tools we suggest most. Others fall back to the registry. */
const ACTION_COPY: Record<string, { single: string; detail: string; many?: string; manyDetail?: string }> = {
  'compress-pdf': { single: 'Compress', detail: 'Make it smaller for email and upload forms', many: 'Compress all', manyDetail: 'Each PDF made smaller' },
  'pdf-editor': { single: 'Edit pages', detail: 'Reorder, rotate, delete, split or merge', many: 'Merge into one PDF', manyDetail: 'Combine them, then reorder pages' },
  'sign-pdf': { single: 'Sign', detail: 'Draw, type or upload your signature' },
  'pdf-to-word': { single: 'Convert to Word', detail: 'Editable DOCX document' },
  'pdf-to-images': { single: 'Convert to images', detail: 'Each page as JPG or PNG' },
  'protect-pdf': { single: 'Protect', detail: 'Add a password' },
  'ocr-pdf': { single: 'Make searchable', detail: 'Recognise text in a scanned PDF' },
  'pdf-to-text': { single: 'Extract text', detail: 'Plain text from every page' },
  'pdf-to-excel': { single: 'Convert to Excel', detail: 'Pull tables into a spreadsheet' },
  'unlock-pdf': { single: 'Unlock', detail: 'Remove a password you know' },
  'image-compress': { single: 'Compress', detail: 'Smaller file, same look', many: 'Compress all', manyDetail: 'Each image made smaller' },
  'image-convert': { single: 'Convert', detail: 'PNG, JPG or WebP', many: 'Convert all', manyDetail: 'PNG, JPG or WebP' },
  'image-resize': { single: 'Resize', detail: 'Exact pixels or a percentage', many: 'Resize all', manyDetail: 'Same size for every image' },
  'remove-background': { single: 'Remove background', detail: 'Transparent, white or black' },
  'remove-metadata': { single: 'Remove location data', detail: 'Strip GPS, camera and date info' },
  'heic-to-jpg': { single: 'Convert to JPG', detail: 'Works everywhere', many: 'Convert all to JPG', manyDetail: 'Works everywhere' },
  'svg-to-png': { single: 'Convert to PNG', detail: 'Sharp, at any size' },
  'video-convert': { single: 'Convert', detail: 'MP4 or WebM' },
  'video-to-gif': { single: 'Make a GIF', detail: 'Trim a short clip' },
  'video-to-audio': { single: 'Extract audio', detail: 'Save just the soundtrack' },
  'audio-convert': { single: 'Convert', detail: 'MP3, WAV, AAC, FLAC and more', many: 'Convert all', manyDetail: 'MP3, WAV, AAC, FLAC and more' },
  'word-to-pdf': { single: 'Convert to PDF', detail: 'Ready to share or print' },
  'powerpoint-to-pdf': { single: 'Convert to PDF', detail: 'One slide per page' },
  'excel-to-pdf': { single: 'Convert to PDF', detail: 'Ready to share or print' },
  'excel-to-csv': { single: 'Convert to CSV', detail: 'Plain comma-separated text' },
  'excel-to-json': { single: 'Convert to JSON', detail: 'Rows as JSON objects' },
  'csv-to-excel': { single: 'Convert to Excel', detail: 'A formatted .xlsx file' },
  'csv-to-json': { single: 'Convert to JSON', detail: 'Rows as JSON objects' },
  'json-to-csv': { single: 'Convert to CSV', detail: 'Flatten records into a table' },
  'json-to-excel': { single: 'Convert to Excel', detail: 'A formatted .xlsx file' },
  'markdown-to-html': { single: 'Convert to HTML', detail: 'Clean, accessible markup' },
  'html-to-markdown': { single: 'Convert to Markdown', detail: 'Structured Markdown text' },
  'word-counter': { single: 'Count words', detail: 'Words, characters and reading time' },
  'case-converter': { single: 'Change case', detail: 'UPPER, Title, snake_case and more' },
};

/** Preferred order per kind; anything else that accepts the files follows in registry order. */
const PREFERRED: Partial<Record<FileKind, string[]>> = {
  pdf: ['compress-pdf', 'pdf-editor', 'sign-pdf', 'pdf-to-word', 'pdf-to-images', 'protect-pdf', 'ocr-pdf', 'pdf-to-text', 'pdf-to-excel', 'unlock-pdf'],
  image: ['image-compress', 'heic-to-jpg', 'image-resize', 'image-convert', 'remove-background', 'pdf-editor', 'remove-metadata', 'svg-to-png'],
  video: ['video-convert', 'video-to-gif', 'video-to-audio'],
  document: ['word-to-pdf', 'powerpoint-to-pdf'],
  spreadsheet: ['excel-to-pdf', 'excel-to-csv', 'excel-to-json', 'csv-to-excel', 'csv-to-json'],
};

const IMAGE_EDITOR_ACTIONS: FileAction[] = [
  { key: 'editor-passport', toolId: 'image-editor', intent: 'passport', title: 'Passport photo', detail: '35×45 mm, 2×2 in and more' },
  { key: 'editor-crop', toolId: 'image-editor', intent: 'crop', title: 'Crop', detail: '1:1, 4:5, 16:9 or free' },
  { key: 'editor-compress', toolId: 'image-editor', intent: 'compress', title: 'Reduce to KB', detail: 'Hit upload-form size limits' },
];

/** Tools with their own page that can still be opened with a file. */
const HANDOFF_TOOLS = new Set(['image-editor', 'pdf-editor', 'sign-pdf']);

/** Can this tool be opened with files already loaded? */
export function canReceiveFiles(tool: ToolDefinition): boolean {
  return HANDOFF_TOOLS.has(tool.id) || !CUSTOM_PAGE_TOOLS.has(tool.id);
}

function accepts(tool: ToolDefinition, files: File[]): boolean {
  if (files.length > 1 && !tool.inputs.multiple) return false;
  if (tool.inputs.maxFiles && files.length > tool.inputs.maxFiles) return false;
  return files.every((f) => tool.inputs.extensions.includes(extensionOf(f.name)));
}

/** Every tool that can open these files right away, best first. */
export function matchingTools(files: File[]): ToolDefinition[] {
  if (files.length === 0) return [];
  const matches = TOOLS.filter((t) => canReceiveFiles(t) && t.id !== 'image-editor' && accepts(t, files));
  const order = PREFERRED[kindOfAll(files)] ?? [];
  const rank = (t: ToolDefinition): number => {
    const i = order.indexOf(t.id);
    return i === -1 ? order.length + TOOLS.indexOf(t) : i;
  };
  return matches.sort((a, b) => rank(a) - rank(b));
}

/** Suggested actions for the home page, best first. */
export function suggestActions(files: File[]): FileAction[] {
  const many = files.length > 1;
  const actions: FileAction[] = matchingTools(files).map((tool) => {
    const copy = ACTION_COPY[tool.id];
    return {
      key: tool.id,
      toolId: tool.id,
      title: (many ? copy?.many : copy?.single) ?? copy?.single ?? tool.name,
      detail: (many ? copy?.manyDetail : copy?.detail) ?? copy?.detail ?? tool.description,
    };
  });
  // A single photo also gets the editor's quick starts, after the top two.
  const editor = TOOLS.find((t) => t.id === 'image-editor');
  if (!many && editor && accepts(editor, files)) actions.splice(2, 0, ...IMAGE_EDITOR_ACTIONS);
  return actions;
}

/** Load the files into the tool so it opens ready to go. Returns the tool id to navigate to. */
export function handFilesTo(action: FileAction, files: File[]): string {
  const tool = TOOLS.find((t) => t.id === action.toolId);
  if (!tool) return action.toolId;
  if (tool.id === 'image-editor') {
    setEditorHandoff({ file: files[0], intent: action.intent });
  } else if (tool.id === 'pdf-editor') {
    setPdfEditorHandoff(files);
  } else if (tool.id === 'sign-pdf') {
    if (files[0]) setSignPdfHandoff(files[0]);
  } else if (tool.instant) {
    if (files[0]) setInstantHandoff(tool.id, files[0]);
  } else {
    const accepted = files.filter((f) => tool.inputs.extensions.includes(extensionOf(f.name)));
    // Added to the tool's queue, not replacing it: a conversion there may still be running.
    useQueueStore.getState().addFiles(tool.id, tool.inputs.multiple ? accepted : accepted.slice(0, 1), tool.outputs[0]?.value ?? '');
  }
  return tool.id;
}

/** Tools that need our server: shown apart on the home page. */
export const SERVER_FEATURED = ['chat-pdf', 'youtube'] as const;
