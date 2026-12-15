import { EngineError } from '../types';
import type { PixelSize } from '../image/limits';
import type { TiffReply, TiffRequest } from '../../../workers/tiff.worker';

/**
 * HEIC (iPhone photos) and TIFF (scanners, fax) pictures for the PDF tools.
 * Browsers can't draw either, so they are decoded here into JPEG or PNG files
 * that the PDF Editor and Scan to PDF handle like any other picture.
 */

export const HEIC_EXTENSIONS = ['heic', 'heif'];
export const TIFF_EXTENSIONS = ['tif', 'tiff'];
/** Largest HEIC or TIFF page we decode: 64 megapixels (48 MP phone photos fit). */
export const MAX_DECODE_PIXELS = 64_000_000;
/** Most pages taken from one TIFF. */
export const MAX_TIFF_PAGES = 200;
/** A TIFF taking longer than this to decode is given up on (a crafted file can loop forever). */
const TIFF_TIMEOUT_MS = 60_000;

function extension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

function stem(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name || 'image';
}

export function isHeicFile(file: File): boolean {
  return HEIC_EXTENSIONS.includes(extension(file.name)) || /^image\/hei[cf]/i.test(file.type);
}

export function isTiffFile(file: File): boolean {
  return TIFF_EXTENSIONS.includes(extension(file.name)) || file.type === 'image/tiff';
}

/**
 * The largest picture size a HEIC file declares (its 'ispe' boxes), without
 * decoding it. A grid photo declares the whole picture and each tile; the
 * largest is the whole picture. Null when none is found in `b`.
 */
export function heicHeaderSize(b: Uint8Array): PixelSize | null {
  let best: PixelSize | null = null;
  // 'ispe' box: size (4), type (4), version and flags (4), width (4), height (4).
  for (let i = 4; i + 16 <= b.length; i++) {
    if (b[i] !== 0x69 || b[i + 1] !== 0x73 || b[i + 2] !== 0x70 || b[i + 3] !== 0x65) continue;
    const at = i + 8;
    const u32 = (o: number) => (((b[o] ?? 0) << 24) >>> 0) + (((b[o + 1] ?? 0) << 16) | ((b[o + 2] ?? 0) << 8) | (b[o + 3] ?? 0));
    const width = u32(at);
    const height = u32(at + 4);
    if (!best || width * height > best.width * best.height) best = { width, height };
  }
  return best;
}

function tooLarge(name: string, size: PixelSize): EngineError {
  return new EngineError(
    'FILE_TOO_LARGE',
    `${name} is ${size.width} × ${size.height} pixels, too large to open here (the limit is ${MAX_DECODE_PIXELS / 1e6} megapixels).`,
  );
}

/** An iPhone HEIC photo as a JPEG file. */
export async function heicToJpeg(file: File): Promise<File> {
  const head = new Uint8Array(await file.slice(0, 512 * 1024).arrayBuffer());
  const size = heicHeaderSize(head);
  if (size && size.width * size.height > MAX_DECODE_PIXELS) throw tooLarge(file.name, size);
  let out: Blob | Blob[];
  try {
    const mod = await import('heic2any');
    const heic2any = mod.default || mod;
    out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.92 });
  } catch {
    throw new EngineError('FILE_CORRUPT', `Could not read the photo ${file.name}. It may not be a HEIC picture.`);
  }
  const blob = Array.isArray(out) ? out[0] : out;
  if (!blob) throw new EngineError('FILE_CORRUPT', `Could not read the photo ${file.name}.`);
  return new File([blob], `${stem(file.name)}.jpg`, { type: 'image/jpeg' });
}

/** RGBA pixels as a JPEG (opaque) or PNG (with transparency) file. */
async function rgbaToFile(rgba: Uint8Array, width: number, height: number, name: string): Promise<File> {
  let opaque = true;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] !== 255) {
      opaque = false;
      break;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new EngineError('CONVERSION_FAILED', 'Canvas is unavailable in this browser.');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, rgba.length), width, height), 0, 0);
  const type = opaque ? 'image/jpeg' : 'image/png';
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new EngineError('CONVERSION_FAILED', `Could not convert ${name}.`);
  return new File([blob], `${name}.${opaque ? 'jpg' : 'png'}`, { type });
}

/** Each page of a TIFF as a JPEG or PNG file, decoded in a worker with a time limit. */
export async function tiffToImages(file: File): Promise<File[]> {
  const bytes = await file.arrayBuffer();
  const worker = new Worker(new URL('../../../workers/tiff.worker.ts', import.meta.url), { type: 'module' });
  const base = stem(file.name);
  const ask = (request: TiffRequest, transfer: Transferable[] = []): Promise<TiffReply> =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new EngineError('FILE_CORRUPT', `${file.name} took too long to read. It may be damaged.`)),
        TIFF_TIMEOUT_MS,
      );
      worker.onerror = (event) => {
        event.preventDefault();
        clearTimeout(timer);
        reject(new EngineError('FILE_CORRUPT', `Could not read ${file.name}. It may be damaged.`));
      };
      worker.onmessage = ({ data }: MessageEvent<TiffReply>) => {
        clearTimeout(timer);
        if (data.kind === 'error') reject(new EngineError('FILE_CORRUPT', `${file.name}: ${data.message}`));
        else resolve(data);
      };
      worker.postMessage(request, transfer);
    });
  try {
    const opened = await ask(
      { kind: 'open', bytes, limits: { maxPixels: MAX_DECODE_PIXELS, maxPages: MAX_TIFF_PAGES } },
      [bytes],
    );
    const count = opened.kind === 'opened' ? opened.count : 0;
    const files: File[] = [];
    for (let index = 0; index < count; index++) {
      const page = await ask({ kind: 'page', index });
      if (page.kind !== 'page') throw new EngineError('FILE_CORRUPT', `Could not read ${file.name}.`);
      files.push(await rgbaToFile(page.rgba, page.width, page.height, count > 1 ? `${base} (page ${index + 1})` : base));
    }
    return files;
  } finally {
    worker.terminate();
  }
}

/**
 * A picture the browser can draw: HEIC and TIFF files are decoded (a TIFF can
 * give several pages); other files are returned as they are.
 */
export async function toDrawableImages(file: File): Promise<File[]> {
  if (isHeicFile(file)) return [await heicToJpeg(file)];
  if (isTiffFile(file)) return tiffToImages(file);
  return [file];
}
