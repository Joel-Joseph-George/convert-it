/**
 * A small ICO writer. Each size is stored as a PNG inside the .ico, which
 * every browser and Windows Vista onwards reads. Plain bytes in and out.
 *
 * Layout: a 6-byte header (reserved 0, type 1 = icon, image count), one 16-byte
 * directory entry per image, then the PNG data one after another.
 */

export interface IcoImage {
  /** Width and height in pixels (icons are square), 1–256. */
  size: number;
  png: Uint8Array;
}

const HEADER = 6;
const ENTRY = 16;

export function encodeIco(images: IcoImage[]): Uint8Array {
  if (images.length === 0) throw new Error('An icon needs at least one image.');
  const sorted = [...images].sort((a, b) => a.size - b.size);
  const total = HEADER + ENTRY * sorted.length + sorted.reduce((n, img) => n + img.png.length, 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // 1 = icon
  view.setUint16(4, sorted.length, true);
  let offset = HEADER + ENTRY * sorted.length;
  sorted.forEach((img, i) => {
    if (img.size < 1 || img.size > 256) throw new Error(`Icon sizes go up to 256 pixels, not ${img.size}.`);
    const at = HEADER + i * ENTRY;
    const dim = img.size === 256 ? 0 : img.size; // 0 means 256
    out[at] = dim; // width
    out[at + 1] = dim; // height
    out[at + 2] = 0; // palette colours: none
    out[at + 3] = 0; // reserved
    view.setUint16(at + 4, 1, true); // colour planes
    view.setUint16(at + 6, 32, true); // bits per pixel
    view.setUint32(at + 8, img.png.length, true);
    view.setUint32(at + 12, offset, true);
    out.set(img.png, offset);
    offset += img.png.length;
  });
  return out;
}

export interface IcoEntry {
  width: number;
  height: number;
  bitCount: number;
  bytes: number;
  offset: number;
}

/** Read an ICO's directory (for checks and tests). Null if it isn't an icon. */
export function readIcoDirectory(bytes: Uint8Array): IcoEntry[] | null {
  if (bytes.length < HEADER) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) return null;
  const count = view.getUint16(4, true);
  if (bytes.length < HEADER + count * ENTRY) return null;
  const entries: IcoEntry[] = [];
  for (let i = 0; i < count; i++) {
    const at = HEADER + i * ENTRY;
    entries.push({
      width: bytes[at] || 256,
      height: bytes[at + 1] || 256,
      bitCount: view.getUint16(at + 6, true),
      bytes: view.getUint32(at + 8, true),
      offset: view.getUint32(at + 12, true),
    });
  }
  return entries;
}

/** Sizes a favicon.ico holds. */
export const FAVICON_ICO_SIZES = [16, 32, 48];

/** PNG files in the favicon pack: name and size. */
export const FAVICON_PNGS: { name: string; size: number }[] = [
  { name: 'favicon-16x16.png', size: 16 },
  { name: 'favicon-32x32.png', size: 32 },
  { name: 'apple-touch-icon.png', size: 180 },
  { name: 'android-chrome-192x192.png', size: 192 },
  { name: 'android-chrome-512x512.png', size: 512 },
];

/** Sizes "Image to ICO" can include. */
export const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

/** The sizes picked in the options (`size16: true`, ...), or the defaults if none are. */
export function pickedIcoSizes(options: Record<string, unknown>): number[] {
  const picked = ICO_SIZES.filter((s) => options[`size${s}`] === true);
  return picked.length > 0 ? picked : [16, 32, 48, 256];
}

export function webManifest(name: string, themeColor: string): string {
  const appName = name.trim() || 'My site';
  return `${JSON.stringify(
    {
      name: appName,
      short_name: appName.length > 12 ? appName.slice(0, 12).trim() : appName,
      icons: [
        { src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
        { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
      ],
      theme_color: themeColor,
      background_color: themeColor,
      display: 'standalone',
    },
    null,
    2,
  )}\n`;
}

export function faviconSnippet(): string {
  return [
    '<!-- Put the files in your site\'s root folder, then add these lines to <head>. -->',
    '<link rel="icon" href="/favicon.ico" sizes="48x48">',
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">',
    '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">',
    '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">',
    '<link rel="manifest" href="/site.webmanifest">',
    '',
  ].join('\n');
}

/**
 * Where the image goes inside a square icon of `size`: scaled to fit inside the
 * padding (a share of the size, 0–0.4), centred, aspect ratio kept.
 */
export function fitInSquare(
  srcW: number,
  srcH: number,
  size: number,
  padding: number,
): { x: number; y: number; w: number; h: number } {
  const inner = size * (1 - 2 * Math.min(0.4, Math.max(0, padding)));
  const scale = inner / Math.max(srcW, srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  return { x: (size - w) / 2, y: (size - h) / 2, w, h };
}
