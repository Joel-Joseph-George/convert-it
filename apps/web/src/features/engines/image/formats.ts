import { EngineError } from '../types';
import type { AvifReply, AvifRequest } from '../../../workers/avif.worker';
import { MAX_INPUT_PIXELS } from './limits';

/**
 * Formats browsers can't save from a canvas (AVIF, GIF, BMP) or can't open
 * (TIFF, and AVIF in older browsers), for the Image Converter.
 */

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, 8 bits a channel. */
  data: Uint8ClampedArray<ArrayBuffer>;
}

export function isTiff(file: File): boolean {
  return /\.tiff?$/i.test(file.name) || file.type === 'image/tiff';
}

export function isHeic(file: File): boolean {
  return /\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/i.test(file.type);
}

export function isAvif(file: File): boolean {
  return /\.avif$/i.test(file.name) || file.type === 'image/avif';
}

/**
 * A 24-bit BMP (the kind every program opens). BMP has no transparency that
 * programs agree on, so transparent pixels are put on white.
 */
export function encodeBmp({ width, height, data }: Pixels): Uint8Array {
  const rowBytes = Math.ceil((width * 3) / 4) * 4;
  const imageBytes = rowBytes * height;
  const out = new Uint8Array(54 + imageBytes);
  const view = new DataView(out.buffer);
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, out.length, true);
  view.setUint32(10, 54, true); // Pixel data offset.
  view.setUint32(14, 40, true); // BITMAPINFOHEADER.
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // Positive: rows go bottom to top.
  view.setUint16(26, 1, true); // Planes.
  view.setUint16(28, 24, true); // Bits per pixel.
  view.setUint32(34, imageBytes, true);
  view.setInt32(38, 2835, true); // 72 dpi.
  view.setInt32(42, 2835, true);
  for (let y = 0; y < height; y++) {
    let o = 54 + (height - 1 - y) * rowBytes;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = (data[i + 3] ?? 255) / 255;
      const white = 255 * (1 - a);
      out[o++] = Math.round((data[i + 2] ?? 0) * a + white);
      out[o++] = Math.round((data[i + 1] ?? 0) * a + white);
      out[o++] = Math.round((data[i] ?? 0) * a + white);
    }
  }
  return out;
}

/** A still GIF (256 colours). Fully transparent pixels stay transparent. */
export async function encodeGif({ width, height, data }: Pixels): Promise<Uint8Array> {
  const { GIFEncoder, applyPalette, quantize } = await import('gifenc');
  let transparent = false;
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 255) < 128) {
      transparent = true;
      break;
    }
  }
  const gif = GIFEncoder();
  if (transparent) {
    const palette = quantize(data, 256, { format: 'rgba4444', oneBitAlpha: true });
    const index = applyPalette(data, palette, 'rgba4444');
    const transparentIndex = Math.max(0, palette.findIndex((c) => c[3] === 0));
    gif.writeFrame(index, width, height, { palette, transparent: true, transparentIndex });
  } else {
    const palette = quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), width, height, { palette });
  }
  gif.finish();
  return gif.bytes();
}

/** The first picture in a TIFF, refused before decoding if it claims to be too big. */
export async function decodeTiff(bytes: ArrayBuffer, name = 'This TIFF'): Promise<Pixels> {
  // utif2 is CommonJS: bundlers may put its exports on `default`.
  const mod = await import('utif2');
  const UTIF = (mod as unknown as { default?: typeof mod }).default ?? mod;
  let ifds: ReturnType<typeof UTIF.decode>;
  try {
    ifds = UTIF.decode(bytes);
  } catch {
    throw new EngineError('FILE_CORRUPT', `Could not read ${name}: it isn't a TIFF this tool can open.`);
  }
  // Skip thumbnails (NewSubfileType 1) when a full picture follows.
  const ifd = ifds.find((d) => !(Array.isArray(d.t254) && d.t254[0] === 1)) ?? ifds[0];
  if (!ifd) throw new EngineError('FILE_CORRUPT', `${name} has no picture in it.`);
  const width = Number(Array.isArray(ifd.t256) ? ifd.t256[0] : 0);
  const height = Number(Array.isArray(ifd.t257) ? ifd.t257[0] : 0);
  if (!(width > 0 && height > 0)) throw new EngineError('FILE_CORRUPT', `${name} has no picture size.`);
  if (width * height > MAX_INPUT_PIXELS) {
    throw new EngineError(
      'FILE_TOO_LARGE',
      `${name} is ${width} × ${height} pixels, too large to open here (the limit is about 200 megapixels).`,
    );
  }
  try {
    UTIF.decodeImage(bytes, ifd);
    const rgba = UTIF.toRGBA8(ifd);
    if (rgba.length < width * height * 4) throw new Error('short');
    return { width, height, data: new Uint8ClampedArray(rgba.subarray(0, width * height * 4)) };
  } catch {
    throw new EngineError('FILE_CORRUPT', `Could not decode ${name}: its compression or colour format isn't supported.`);
  }
}

let worker: Worker | undefined;
let nextId = 1;

type AvifCall = AvifRequest extends infer R ? (R extends AvifRequest ? Omit<R, 'id'> : never) : never;

function avifCall(request: AvifCall, transfer: Transferable[], signal?: AbortSignal): Promise<AvifReply> {
  worker ??= new Worker(new URL('../../../workers/avif.worker.ts', import.meta.url), { type: 'module' });
  const w = worker;
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      w.terminate();
      if (worker === w) worker = undefined;
      reject(new EngineError('CONVERSION_CANCELLED', 'Cancelled.'));
    };
    const onError = () => {
      cleanup();
      w.terminate();
      if (worker === w) worker = undefined;
      reject(new EngineError('CONVERSION_FAILED', 'The AVIF encoder could not start in this browser.'));
    };
    const onMessage = ({ data }: MessageEvent<AvifReply>) => {
      if (data.id !== id) return;
      cleanup();
      resolve(data);
    };
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    signal?.addEventListener('abort', onAbort, { once: true });
    w.postMessage({ ...request, id } as AvifRequest, transfer);
  });
}

/** AVIF at `quality` (0–100), in a worker. */
export async function encodeAvif(pixels: Pixels, quality: number, signal?: AbortSignal): Promise<Uint8Array> {
  const rgba = new Uint8ClampedArray(pixels.data);
  const reply = await avifCall(
    { op: 'encode', width: pixels.width, height: pixels.height, rgba, quality: Math.round(Math.min(100, Math.max(0, quality))) },
    [rgba.buffer],
    signal,
  );
  if ('error' in reply) throw new EngineError('CONVERSION_FAILED', `Could not make the AVIF: ${reply.error}`);
  if (!('bytes' in reply)) throw new EngineError('CONVERSION_FAILED', 'Could not make the AVIF.');
  return new Uint8Array(reply.bytes);
}

/** Decode an AVIF the browser can't open itself. The caller checks its size first. */
export async function decodeAvif(bytes: ArrayBuffer, signal?: AbortSignal): Promise<Pixels> {
  const reply = await avifCall({ op: 'decode', bytes }, [bytes], signal);
  if ('error' in reply) throw new EngineError('FILE_CORRUPT', `Could not decode this AVIF: ${reply.error}`);
  if (!('rgba' in reply)) throw new EngineError('FILE_CORRUPT', 'Could not decode this AVIF.');
  return { width: reply.width, height: reply.height, data: reply.rgba };
}
