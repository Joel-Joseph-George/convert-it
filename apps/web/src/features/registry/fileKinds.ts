/** What kind of file an extension is. Shared by the home page drop and the "Works with" filter. */
export type FileKind = 'pdf' | 'image' | 'video' | 'audio' | 'document' | 'spreadsheet' | 'data' | 'text' | 'mixed' | 'other';

export const KIND_BY_EXT: Record<string, FileKind> = {
  pdf: 'pdf',
  jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', heic: 'image', heif: 'image', avif: 'image', gif: 'image', bmp: 'image', svg: 'image', tif: 'image', tiff: 'image',
  mp4: 'video', webm: 'video', mov: 'video', mkv: 'video', avi: 'video', m4v: 'video',
  mp3: 'audio', wav: 'audio', aac: 'audio', flac: 'audio', m4a: 'audio', ogg: 'audio', opus: 'audio',
  doc: 'document', docx: 'document', ppt: 'document', pptx: 'document', odt: 'document',
  xls: 'spreadsheet', xlsx: 'spreadsheet', ods: 'spreadsheet', csv: 'spreadsheet',
  json: 'data', xml: 'data', yaml: 'data', yml: 'data',
  md: 'text', markdown: 'text', html: 'text', htm: 'text', txt: 'text',
};
