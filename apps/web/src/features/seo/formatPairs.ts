/**
 * Format pages: one page per popular "X to Y" search ("PNG to WebP",
 * "MP4 to MP3"), each opening the tool that does it with the output already
 * chosen. Built as static pages too (vite.config.ts), so they're listed in the
 * sitemap. Only import types here: vite.config.ts reads this at build time.
 *
 * Pairs a tool already has its own page for (HEIC to JPG, SVG to PNG, Word to
 * PDF, Excel to CSV…) are left out, so there are no two pages for one search.
 */

export interface FormatPair {
  /** URL part: /convert/<slug>. */
  slug: string;
  from: string;
  to: string;
  /** The output value the tool is opened with. */
  target: string;
  toolId: string;
}

const LABEL: Record<string, string> = {
  jpg: 'JPG',
  png: 'PNG',
  webp: 'WebP',
  avif: 'AVIF',
  gif: 'GIF',
  bmp: 'BMP',
  tiff: 'TIFF',
  heic: 'HEIC',
  svg: 'SVG',
  mp4: 'MP4',
  webm: 'WebM',
  mov: 'MOV',
  mkv: 'MKV',
  avi: 'AVI',
  wmv: 'WMV',
  flv: 'FLV',
  '3gp': '3GP',
  mpg: 'MPG',
  mp3: 'MP3',
  wav: 'WAV',
  m4a: 'M4A',
  flac: 'FLAC',
  ogg: 'OGG',
  aac: 'AAC',
  opus: 'Opus',
  wma: 'WMA',
  pdf: 'PDF',
  docx: 'Word',
  txt: 'Text',
  html: 'HTML',
  markdown: 'Markdown',
  csv: 'CSV',
  epub: 'EPUB',
};

export const formatLabel = (ext: string): string => LABEL[ext] ?? ext.toUpperCase();

/** What each kind of file is called in the intro line. */
const NOUN: Record<string, string> = {
  'image-convert': 'images',
  'svg-to-png': 'images',
  'video-convert': 'videos',
  'video-to-gif': 'videos',
  'video-to-audio': 'videos',
  'audio-convert': 'audio files',
  'word-to-text': 'documents',
  'pdf-to-images': 'pages',
  'pdf-to-excel': 'tables',
  'epub-converter': 'e-books',
  'pdf-editor': 'images',
};

function pairs(toolId: string, list: string[]): FormatPair[] {
  return list.map((entry) => {
    const [from = '', to = '', target = to] = entry.split(/[>=]/);
    const slug = `${from}-to-${to}`;
    return { slug, from, to, target, toolId };
  });
}

export const FORMAT_PAIRS: FormatPair[] = [
  ...pairs('image-convert', [
    'png>jpg', 'jpg>png', 'png>webp', 'webp>png', 'webp>jpg', 'jpg>webp', 'avif>jpg', 'avif>png',
    'jpg>avif', 'png>avif', 'gif>png', 'bmp>png', 'bmp>jpg', 'tiff>jpg', 'tiff>png', 'heic>png', 'heic>webp',
  ]),
  ...pairs('svg-to-png', ['svg>jpg', 'svg>webp']),
  ...pairs('video-convert', [
    'mp4>webm', 'webm>mp4', 'mov>mp4', 'mkv>mp4', 'avi>mp4', 'wmv>mp4', 'flv>mp4', '3gp>mp4', 'mpg>mp4', 'gif>mp4',
  ]),
  ...pairs('video-to-gif', ['mp4>gif', 'mov>gif', 'webm>gif']),
  ...pairs('video-to-audio', ['mp4>mp3', 'mov>mp3', 'avi>mp3', 'mkv>mp3']),
  ...pairs('audio-convert', [
    'wav>mp3', 'm4a>mp3', 'flac>mp3', 'ogg>mp3', 'aac>mp3', 'opus>mp3', 'wma>mp3', 'mp3>wav', 'm4a>wav', 'flac>wav',
  ]),
  ...pairs('word-to-text', ['docx>txt', 'docx>html', 'docx>markdown=md']),
  ...pairs('pdf-to-images', ['pdf>jpg', 'pdf>png']),
  ...pairs('pdf-to-excel', ['pdf>csv']),
  ...pairs('epub-converter', ['epub>pdf', 'epub>html', 'epub>markdown=md']),
  ...pairs('pdf-editor', ['jpg>pdf', 'png>pdf', 'heic>pdf']),
];

export function findPair(slug: string): FormatPair | undefined {
  return FORMAT_PAIRS.find((p) => p.slug === slug);
}

export function pairTitle(pair: FormatPair): string {
  return `${formatLabel(pair.from)} to ${formatLabel(pair.to)}`;
}

export function pairIntro(pair: FormatPair): string {
  const noun = NOUN[pair.toolId] ?? 'files';
  return `Convert ${formatLabel(pair.from)} ${noun} to ${formatLabel(pair.to)} right here in your browser. Your files never leave your device.`;
}
