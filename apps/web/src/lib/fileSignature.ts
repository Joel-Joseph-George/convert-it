/**
 * What a file really is, from its first bytes ("magic numbers"), and whether
 * its extension agrees. Used by the File Type Detector and the home page drop.
 * Only reads a few kilobytes from the start (and, for ZIP files, the end) of a
 * file, so it is quick on any size.
 */

export interface DetectedType {
  /** Short name, e.g. "PNG image". */
  label: string;
  mime: string;
  /** Extensions this type normally has, most common first. */
  extensions: string[];
  /**
   * Told apart only by how the text starts (a weak sign: a Markdown file can open with "[", an RSS
   * feed with "<?xml"), so any extension that isn't a known binary type still counts as a match.
   */
  text?: boolean;
}

/** How many bytes from the start of a file `detectType` needs. */
export const HEAD_BYTES = 4096;
/** Bytes from the end of a ZIP file read to tell DOCX, XLSX, EPUB and friends apart. */
export const ZIP_TAIL_BYTES = 65536;

type Sig = { offset?: number; bytes: (number | null)[] } & DetectedType;

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

const t = (label: string, mime: string, extensions: string[]): DetectedType => ({ label, mime, extensions });

const SIGNATURES: Sig[] = [
  { bytes: ascii('%PDF-'), ...t('PDF document', 'application/pdf', ['pdf']) },
  { bytes: [0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a], ...t('PNG image', 'image/png', ['png']) },
  { bytes: [0xff, 0xd8, 0xff], ...t('JPEG image', 'image/jpeg', ['jpg', 'jpeg', 'jfif']) },
  { bytes: ascii('GIF87a'), ...t('GIF image', 'image/gif', ['gif']) },
  { bytes: ascii('GIF89a'), ...t('GIF image', 'image/gif', ['gif']) },
  { bytes: [...ascii('RIFF'), null, null, null, null, ...ascii('WEBP')], ...t('WebP image', 'image/webp', ['webp']) },
  { bytes: [...ascii('RIFF'), null, null, null, null, ...ascii('WAVE')], ...t('WAV audio', 'audio/wav', ['wav']) },
  { bytes: [...ascii('RIFF'), null, null, null, null, ...ascii('AVI ')], ...t('AVI video', 'video/x-msvideo', ['avi']) },
  { bytes: [...ascii('FORM'), null, null, null, null, ...ascii('AIFF')], ...t('AIFF audio', 'audio/aiff', ['aiff', 'aif']) },
  { bytes: [0x49, 0x49, 0x2a, 0x00], ...t('TIFF image', 'image/tiff', ['tif', 'tiff']) },
  { bytes: [0x4d, 0x4d, 0x00, 0x2a], ...t('TIFF image', 'image/tiff', ['tif', 'tiff']) },
  { bytes: [0x00, 0x00, 0x01, 0x00], ...t('Windows icon', 'image/x-icon', ['ico']) },
  { bytes: ascii('8BPS'), ...t('Photoshop image', 'image/vnd.adobe.photoshop', ['psd']) },
  { bytes: [0xff, 0x0a], ...t('JPEG XL image', 'image/jxl', ['jxl']) },
  { bytes: [0x00, 0x00, 0x00, 0x0c, ...ascii('JXL '), 0x0d, 0x0a, 0x87, 0x0a], ...t('JPEG XL image', 'image/jxl', ['jxl']) },
  { bytes: ascii('fLaC'), ...t('FLAC audio', 'audio/flac', ['flac']) },
  { bytes: ascii('OggS'), ...t('Ogg audio or video', 'audio/ogg', ['ogg', 'oga', 'opus', 'ogv']) },
  { bytes: ascii('ID3'), ...t('MP3 audio', 'audio/mpeg', ['mp3']) },
  { bytes: ascii('MThd'), ...t('MIDI audio', 'audio/midi', ['mid', 'midi']) },
  { bytes: [0x1f, 0x8b], ...t('Gzip archive', 'application/gzip', ['gz', 'tgz']) },
  { bytes: [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], ...t('7-Zip archive', 'application/x-7z-compressed', ['7z']) },
  { bytes: ascii('Rar!\x1a\x07'), ...t('RAR archive', 'application/vnd.rar', ['rar']) },
  { bytes: ascii('BZh'), ...t('Bzip2 archive', 'application/x-bzip2', ['bz2']) },
  { bytes: [0xfd, ...ascii('7zXZ'), 0x00], ...t('XZ archive', 'application/x-xz', ['xz']) },
  { bytes: [0x28, 0xb5, 0x2f, 0xfd], ...t('Zstandard archive', 'application/zstd', ['zst']) },
  { offset: 257, bytes: ascii('ustar'), ...t('TAR archive', 'application/x-tar', ['tar']) },
  { bytes: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], ...t('Microsoft Office 97–2003 file', 'application/x-ole-storage', ['doc', 'xls', 'ppt', 'msg']) },
  { bytes: ascii('{\\rtf'), ...t('Rich Text document', 'application/rtf', ['rtf']) },
  { bytes: ascii('SQLite format 3\0'), ...t('SQLite database', 'application/vnd.sqlite3', ['sqlite', 'db', 'sqlite3']) },
  { bytes: [0x7f, ...ascii('ELF')], ...t('Linux program (ELF)', 'application/x-elf', ['', 'so', 'elf']) },
  { bytes: [0xcf, 0xfa, 0xed, 0xfe], ...t('macOS program (Mach-O)', 'application/x-mach-binary', ['', 'dylib']) },
  { bytes: [0xca, 0xfe, 0xba, 0xbe], ...t('Java class or macOS universal program', 'application/octet-stream', ['class', '']) },
  { bytes: [0x00, ...ascii('asm')], ...t('WebAssembly module', 'application/wasm', ['wasm']) },
  { bytes: ascii('wOFF'), ...t('WOFF font', 'font/woff', ['woff']) },
  { bytes: ascii('wOF2'), ...t('WOFF2 font', 'font/woff2', ['woff2']) },
  { bytes: [0x00, 0x01, 0x00, 0x00, 0x00], ...t('TrueType font', 'font/ttf', ['ttf']) },
  { bytes: ascii('OTTO'), ...t('OpenType font', 'font/otf', ['otf']) },
  { bytes: ascii('CVTE'), ...t('ConvertIt encrypted file', 'application/octet-stream', ['cvte']) },
  { bytes: [0x1a, 0x45, 0xdf, 0xa3], ...t('Matroska video', 'video/x-matroska', ['mkv', 'mka', 'webm']) },
  { bytes: [0x50, 0x4b, 0x03, 0x04], ...t('ZIP archive', 'application/zip', ['zip']) },
  { bytes: [0x50, 0x4b, 0x05, 0x06], ...t('ZIP archive (empty)', 'application/zip', ['zip']) },
];

/** ISO base media (MP4, MOV, HEIC, AVIF…): "ftyp" at offset 4, then a brand. */
const FTYP_BRANDS: Record<string, DetectedType> = {
  heic: t('HEIC image', 'image/heic', ['heic', 'heif']),
  heix: t('HEIC image', 'image/heic', ['heic', 'heif']),
  heim: t('HEIC image', 'image/heic', ['heic', 'heif']),
  heis: t('HEIC image', 'image/heic', ['heic', 'heif']),
  hevc: t('HEIC image sequence', 'image/heic-sequence', ['heic', 'heif']),
  mif1: t('HEIF image', 'image/heif', ['heif', 'heic']),
  msf1: t('HEIF image sequence', 'image/heif-sequence', ['heif', 'heic']),
  avif: t('AVIF image', 'image/avif', ['avif']),
  avis: t('AVIF image sequence', 'image/avif', ['avif']),
  'qt  ': t('QuickTime video', 'video/quicktime', ['mov', 'qt']),
  'M4A ': t('M4A audio', 'audio/mp4', ['m4a', 'mp4']),
  'M4B ': t('M4B audiobook', 'audio/mp4', ['m4b', 'm4a']),
  'M4V ': t('M4V video', 'video/x-m4v', ['m4v', 'mp4']),
  '3gp4': t('3GP video', 'video/3gpp', ['3gp']),
  '3gp5': t('3GP video', 'video/3gpp', ['3gp']),
  '3g2a': t('3G2 video', 'video/3gpp2', ['3g2']),
  crx: t('Canon raw photo', 'image/x-canon-cr3', ['cr3']),
};
const MP4 = t('MP4 video', 'video/mp4', ['mp4', 'm4v', 'm4a']);

function matches(head: Uint8Array, sig: Sig): boolean {
  const offset = sig.offset ?? 0;
  if (head.length < offset + sig.bytes.length) return false;
  return sig.bytes.every((b, i) => b === null || head[offset + i] === b);
}

function readU32le(bytes: Uint8Array, at: number): number {
  return ((bytes[at] as number) | ((bytes[at + 1] as number) << 8) | ((bytes[at + 2] as number) << 16) | ((bytes[at + 3] as number) << 24)) >>> 0;
}

function text(bytes: Uint8Array, start = 0, end = bytes.length): string {
  let s = '';
  for (let i = start; i < Math.min(end, bytes.length); i++) s += String.fromCharCode(bytes[i] as number);
  return s;
}

/** Office Open XML, OpenDocument and EPUB are ZIP files; the names of the files inside tell them apart. */
function zipKind(head: Uint8Array, tail: Uint8Array | undefined): DetectedType {
  // The first entry of an EPUB or OpenDocument file is an uncompressed "mimetype" file.
  const first = text(head, 30, 30 + 100);
  if (first.startsWith('mimetypeapplication/epub+zip')) return t('EPUB e-book', 'application/epub+zip', ['epub']);
  const od = /^mimetypeapplication\/vnd\.oasis\.opendocument\.(text|spreadsheet|presentation)/.exec(first);
  if (od) {
    const kinds = { text: t('OpenDocument text', 'application/vnd.oasis.opendocument.text', ['odt']), spreadsheet: t('OpenDocument spreadsheet', 'application/vnd.oasis.opendocument.spreadsheet', ['ods']), presentation: t('OpenDocument presentation', 'application/vnd.oasis.opendocument.presentation', ['odp']) };
    return kinds[od[1] as keyof typeof kinds];
  }
  const names = text(head) + (tail ? text(tail) : '');
  if (names.includes('word/document.xml') || names.includes('word/_rels')) {
    return t('Word document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ['docx', 'docm', 'dotx']);
  }
  if (names.includes('xl/workbook.xml') || names.includes('xl/_rels') || names.includes('xl/worksheets')) {
    return t('Excel workbook', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ['xlsx', 'xlsm', 'xltx']);
  }
  if (names.includes('ppt/presentation.xml') || names.includes('ppt/_rels') || names.includes('ppt/slides')) {
    return t('PowerPoint presentation', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ['pptx', 'pptm', 'potx']);
  }
  if (names.includes('AndroidManifest.xml') && names.includes('classes.dex')) return t('Android app', 'application/vnd.android.package-archive', ['apk']);
  if (names.includes('META-INF/MANIFEST.MF')) return t('Java archive', 'application/java-archive', ['jar', 'zip']);
  return t('ZIP archive', 'application/zip', ['zip']);
}

function isUtf8Text(head: Uint8Array): boolean {
  if (head.length === 0) return false;
  if (head.includes(0)) return false;
  try {
    // Cut at the last complete character so a split multi-byte sequence doesn't fail.
    let end = head.length;
    while (end > 0 && end > head.length - 4 && ((head[end - 1] as number) & 0xc0) === 0x80) end--;
    if (end > 0 && (head[end - 1] as number) >= 0xc0) end--;
    new TextDecoder('utf-8', { fatal: true }).decode(head.subarray(0, end));
  } catch {
    return false;
  }
  // Mostly printable: allow tabs and line breaks, not other control characters.
  let control = 0;
  for (const b of head) if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x0c) control++;
  return control / head.length < 0.01;
}

function textKind(head: Uint8Array): DetectedType {
  const start = text(head, 0, 1024).replace(/^\uFEFF|^\xEF\xBB\xBF/, '').trimStart().toLowerCase();
  const kind = (label: string, mime: string, extensions: string[]): DetectedType => ({ ...t(label, mime, extensions), text: true });
  if (start.startsWith('<svg') || (start.startsWith('<?xml') && start.includes('<svg'))) return kind('SVG image', 'image/svg+xml', ['svg']);
  if (start.startsWith('<!doctype html') || start.startsWith('<html')) return kind('HTML page', 'text/html', ['html', 'htm']);
  if (start.startsWith('<?xml')) return kind('XML document', 'application/xml', ['xml']);
  if (start.startsWith('{') || start.startsWith('[')) return kind('JSON or other text', 'application/json', ['json', 'geojson', 'txt']);
  if (start.startsWith('%!ps')) return kind('PostScript document', 'application/postscript', ['ps', 'eps']);
  return kind('Plain text', 'text/plain', ['txt', 'md', 'markdown', 'csv', 'tsv', 'log', 'json', 'yaml', 'yml', 'xml', 'html', 'htm', 'css', 'js', 'ts', 'ini', 'conf', 'srt', 'vtt', 'svg']);
}

/**
 * The file's type from its first bytes (at least HEAD_BYTES, plus the last
 * ZIP_TAIL_BYTES for ZIP-based formats), or null if it isn't one we know.
 */
export function detectType(head: Uint8Array, tail?: Uint8Array): DetectedType | null {
  if (head.length >= 12 && text(head, 4, 8) === 'ftyp') {
    const brand = text(head, 8, 12);
    return FTYP_BRANDS[brand] ?? FTYP_BRANDS[brand.trim()] ?? MP4;
  }
  for (const sig of SIGNATURES) {
    if (!matches(head, sig)) continue;
    if (sig.mime === 'application/zip' && sig.label === 'ZIP archive') return zipKind(head, tail);
    if (sig.mime === 'video/x-matroska' && text(head, 0, 64).includes('webm')) return t('WebM video', 'video/webm', ['webm']);
    return { label: sig.label, mime: sig.mime, extensions: sig.extensions };
  }
  // MP3 without an ID3 tag: an MPEG audio frame sync (11 set bits) and layer III.
  if (head.length >= 2 && head[0] === 0xff && ((head[1] as number) & 0xe0) === 0xe0 && ((head[1] as number) & 0x06) === 0x02) {
    return t('MP3 audio', 'audio/mpeg', ['mp3']);
  }
  if (head.length >= 2 && head[0] === 0xff && ((head[1] as number) & 0xf6) === 0xf0) return t('AAC audio', 'audio/aac', ['aac']);
  // "BM" and "MZ" are only two letters, so text could start with them too: check the header that follows.
  if (text(head, 0, 2) === 'BM' && head.length >= 18 && [12, 40, 52, 56, 64, 108, 124].includes(readU32le(head, 14))) {
    return t('BMP image', 'image/bmp', ['bmp', 'dib']);
  }
  if (text(head, 0, 2) === 'MZ' && head.length >= 64 && !isUtf8Text(head)) {
    return t('Windows program', 'application/vnd.microsoft.portable-executable', ['exe', 'dll', 'msi', 'sys']);
  }
  if (isUtf8Text(head)) return textKind(head);
  return null;
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export type Verdict = 'match' | 'mismatch' | 'unknown';

export interface FileCheck {
  name: string;
  extension: string;
  detected: DetectedType | null;
  verdict: Verdict;
}

/** Extensions of the binary types above: a text file named like one of these really is misnamed. */
const BINARY_EXTENSIONS = new Set(
  [...SIGNATURES.flatMap((sig) => sig.extensions), ...Object.values(FTYP_BRANDS).flatMap((d) => d.extensions), ...MP4.extensions,
    'docx', 'docm', 'dotx', 'xlsx', 'xlsm', 'xltx', 'pptx', 'pptm', 'potx', 'epub', 'odt', 'ods', 'odp', 'apk', 'jar',
    'bmp', 'dib', 'exe', 'dll', 'msi', 'sys', 'mp3', 'aac'].filter(Boolean),
);

/** Does the extension agree with what the bytes say? */
export function verdictFor(extension: string, detected: DetectedType | null): Verdict {
  if (!detected) return 'unknown';
  if (detected.extensions.includes(extension)) return 'match';
  if (detected.text && !BINARY_EXTENSIONS.has(extension)) return 'match';
  return 'mismatch';
}

/** Read just enough of a file and say what it is. */
export async function checkFile(file: Blob & { name: string }): Promise<FileCheck> {
  const head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
  let tail: Uint8Array | undefined;
  if (head[0] === 0x50 && head[1] === 0x4b && file.size > HEAD_BYTES) {
    tail = new Uint8Array(await file.slice(Math.max(HEAD_BYTES, file.size - ZIP_TAIL_BYTES)).arrayBuffer());
  }
  const detected = detectType(head, tail);
  const extension = extensionOf(file.name);
  return { name: file.name, extension, detected, verdict: verdictFor(extension, detected) };
}
