import { EngineError } from '../types';

/**
 * Size limits for untrusted pictures. A small file can claim to be a huge
 * picture (a "decompression bomb"): decoding it would take gigabytes. So the
 * size is read from the file header first, and pictures we make are kept
 * within what canvases can hold on phones.
 */

/** Largest picture we decode: 200 megapixels (the biggest phone sensors). */
export const MAX_INPUT_PIXELS = 200_000_000;
/** Longest side of a picture we make. */
export const MAX_OUTPUT_SIDE = 16_384;
/** Most pixels in a picture we make (mobile Safari refuses canvases much past this). */
export const MAX_OUTPUT_PIXELS = 40_000_000;

export interface PixelSize {
  width: number;
  height: number;
}

const u16be = (b: Uint8Array, i: number): number => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u16le = (b: Uint8Array, i: number): number => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
const u24le = (b: Uint8Array, i: number): number => u16le(b, i) | ((b[i + 2] ?? 0) << 16);
const u32be = (b: Uint8Array, i: number): number => u16be(b, i) * 65536 + u16be(b, i + 2);
const i32le = (b: Uint8Array, i: number): number => (u16le(b, i) | (u16le(b, i + 2) << 16)) | 0;

function ascii(b: Uint8Array, at: number, text: string): boolean {
  for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

const u16 = (b: Uint8Array, i: number, le: boolean): number => (le ? u16le(b, i) : u16be(b, i));
const u32 = (b: Uint8Array, i: number, le: boolean): number => (le ? u16le(b, i) + u16le(b, i + 2) * 65536 : u32be(b, i));

/**
 * The size in a TIFF's first image directory (tags 256 and 257). Null if the
 * directory is past `b` or has no size.
 */
function tiffSize(b: Uint8Array): PixelSize | null {
  const le = b[0] === 0x49;
  const ifd = u32(b, 4, le);
  if (ifd + 2 > b.length) return null;
  const count = u16(b, ifd, le);
  let width = 0;
  let height = 0;
  for (let n = 0; n < count; n++) {
    const at = ifd + 2 + n * 12;
    if (at + 12 > b.length) return null;
    const tag = u16(b, at, le);
    if (tag !== 256 && tag !== 257) continue;
    // Type 3 is SHORT (in the first two bytes of the value), 4 is LONG.
    const value = u16(b, at + 2, le) === 3 ? u16(b, at + 8, le) : u32(b, at + 8, le);
    if (tag === 256) width = value;
    else height = value;
  }
  return width > 0 && height > 0 ? { width, height } : null;
}

/** ISO boxes (HEIC, AVIF) inside `b[start, end)`: [type, payload start, box end]. */
function* boxes(b: Uint8Array, start: number, end: number): Generator<[string, number, number]> {
  let i = start;
  while (i + 8 <= end) {
    let size = u32be(b, i);
    let header = 8;
    if (size === 1) {
      // A 64-bit size: anything past 4 GB is past the header we read anyway.
      size = u32be(b, i + 8) * 2 ** 32 + u32be(b, i + 12);
      header = 16;
    } else if (size === 0) {
      size = end - i;
    }
    if (size < header) return;
    const type = String.fromCharCode(b[i + 4] ?? 0, b[i + 5] ?? 0, b[i + 6] ?? 0, b[i + 7] ?? 0);
    yield [type, i + header, Math.min(end, i + size)];
    i += size;
  }
}

/**
 * The largest picture a HEIC or AVIF says it holds: the biggest `ispe`
 * (image size) property in meta > iprp > ipco. A HEIC photo is stored as
 * tiles, each with its own ispe, plus one for the whole grid.
 */
function heifSize(b: Uint8Array): PixelSize | null {
  let best: PixelSize | null = null;
  for (const [type, start, end] of boxes(b, 0, b.length)) {
    if (type !== 'meta') continue;
    // meta is a "full box": 4 bytes of version and flags come first.
    for (const [t1, s1, e1] of boxes(b, start + 4, end)) {
      if (t1 !== 'iprp') continue;
      for (const [t2, s2, e2] of boxes(b, s1, e1)) {
        if (t2 !== 'ipco') continue;
        for (const [t3, s3, e3] of boxes(b, s2, e2)) {
          if (t3 !== 'ispe' || s3 + 12 > e3) continue;
          const width = u32be(b, s3 + 4);
          const height = u32be(b, s3 + 8);
          if (!best || width * height > best.width * best.height) best = { width, height };
        }
      }
    }
  }
  return best;
}

/**
 * The picture size a PNG, JPEG, GIF, WebP, BMP, TIFF, HEIC or AVIF header
 * claims, without decoding it. Null when the format isn't one of those or the
 * header is cut off.
 */
export function imageHeaderSize(b: Uint8Array): PixelSize | null {
  if (b.length >= 8 && ((ascii(b, 0, 'II') && b[2] === 42 && b[3] === 0) || (ascii(b, 0, 'MM') && b[2] === 0 && b[3] === 42))) {
    return tiffSize(b);
  }
  if (b.length >= 12 && ascii(b, 4, 'ftyp')) return heifSize(b);
  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 'PNG') && ascii(b, 12, 'IHDR')) {
    return { width: u32be(b, 16), height: u32be(b, 20) };
  }
  if (b.length >= 10 && (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a'))) {
    return { width: u16le(b, 6), height: u16le(b, 8) };
  }
  if (b.length >= 26 && ascii(b, 0, 'BM')) {
    return { width: Math.abs(i32le(b, 18)), height: Math.abs(i32le(b, 22)) };
  }
  if (b.length >= 30 && ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) {
    if (ascii(b, 12, 'VP8X')) return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
    if (ascii(b, 12, 'VP8L') && b[20] === 0x2f) {
      const bits = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (ascii(b, 12, 'VP8 ')) return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    return null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1] ?? 0;
      if (marker === 0xff) {
        i++; // Fill byte.
        continue;
      }
      // Start-of-frame markers carry the size; C4 (DHT), C8 and CC (DAC) don't.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: u16be(b, i + 7), height: u16be(b, i + 5) };
      }
      if (marker === 0xd9 || marker === 0xda) return null;
      i += 2 + u16be(b, i + 2);
    }
  }
  return null;
}

/** How many bytes of a file to read for its header (JPEGs keep EXIF and thumbnails first). */
export const HEADER_BYTES = 512 * 1024;

/** Refuse a file whose header claims a picture too big to open safely. */
export async function checkInputSize(file: Blob & { name?: string }): Promise<void> {
  const head = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer());
  const size = imageHeaderSize(head);
  if (size && size.width * size.height > MAX_INPUT_PIXELS) {
    throw new EngineError(
      'FILE_TOO_LARGE',
      `${file.name ?? 'This image'} is ${size.width} × ${size.height} pixels, too large to open here (the limit is about 200 megapixels).`,
    );
  }
}

/**
 * A scale factor (at most 1) that brings width × height within the output
 * limits, so a stitched or framed picture can always be made.
 */
export function fitScale(width: number, height: number, maxSide = MAX_OUTPUT_SIDE, maxPixels = MAX_OUTPUT_PIXELS): number {
  if (!(width > 0 && height > 0)) return 1;
  return Math.min(1, maxSide / width, maxSide / height, Math.sqrt(maxPixels / (width * height)));
}

/** Refuse output sizes the user typed that are too big to make. */
export function checkOutputSize(width: number, height: number): void {
  if (width > MAX_OUTPUT_SIDE || height > MAX_OUTPUT_SIDE || width * height > MAX_OUTPUT_PIXELS) {
    throw new EngineError(
      'INVALID_OPTIONS',
      `${width} × ${height} pixels is too large. Keep each side under ${MAX_OUTPUT_SIDE.toLocaleString('en')} pixels and the picture under 40 megapixels.`,
    );
  }
}
