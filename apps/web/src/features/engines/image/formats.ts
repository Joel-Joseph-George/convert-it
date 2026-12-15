import { EngineError } from '../types';
import type { CodecReply, CodecRequest } from '../../../workers/imageCodecs.worker';
import { MAX_OUTPUT_PIXELS } from './limits';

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
    const transparentIndex = palette.findIndex((c) => c[3] === 0);
    // If no colour came out fully transparent, write the frame without transparency.
    gif.writeFrame(index, width, height, { palette, transparent: transparentIndex >= 0, transparentIndex: Math.max(0, transparentIndex) });
  } else {
    const palette = quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), width, height, { palette });
  }
  gif.finish();
  return gif.bytes();
}

/**
 * Largest picture our own decoders (TIFF, and AVIF where the browser can't)
 * open: they hold several copies of the pixels, which phones can't afford
 * at the 200-megapixel limit the browser's own decoders get.
 */
export const MAX_SOFTWARE_PIXELS = MAX_OUTPUT_PIXELS;

/** A TIFF or AVIF that takes longer than this to decode is stopped. */
const DECODE_TIMEOUT_MS = 60_000;

/** Run one codec call in its own worker, ended afterwards, on cancel or on a timeout. */
function codecCall(request: CodecRequest, transfer: Transferable[], signal?: AbortSignal, timeoutMs = 0): Promise<CodecReply> {
  if (signal?.aborted) return Promise.reject(new EngineError('CONVERSION_CANCELLED', 'Cancelled.'));
  const worker = new Worker(new URL('../../../workers/imageCodecs.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<CodecReply>((resolve, reject) => {
    let timer: number | undefined;
    const finish = () => {
      worker.terminate();
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      finish();
      reject(new EngineError('CONVERSION_CANCELLED', 'Cancelled.'));
    };
    worker.onmessage = ({ data }: MessageEvent<CodecReply>) => {
      finish();
      resolve(data);
    };
    worker.onerror = () => {
      finish();
      reject(new EngineError('CONVERSION_FAILED', 'The image codec could not start in this browser.'));
    };
    worker.onmessageerror = () => {
      finish();
      reject(new EngineError('CONVERSION_FAILED', 'The image codec sent back something unreadable.'));
    };
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        finish();
        reject(new EngineError('CONVERSION_FAILED', 'Opening this image took too long, so it was stopped.'));
      }, timeoutMs) as unknown as number;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    worker.postMessage(request, transfer);
  });
}

function pixelsFrom(reply: CodecReply, name: string, what: string): Pixels {
  if ('rgba' in reply) return { width: reply.width, height: reply.height, data: reply.rgba };
  if ('error' in reply && reply.code === 'FILE_TOO_LARGE') {
    throw new EngineError(
      'FILE_TOO_LARGE',
      `${name} is ${reply.error}, too large to open here (the limit for ${what} files is about ${MAX_SOFTWARE_PIXELS / 1_000_000} megapixels).`,
    );
  }
  const detail = 'error' in reply ? reply.error : 'unexpected reply';
  throw new EngineError('FILE_CORRUPT', `Could not open ${name} as ${what}: ${detail}`);
}

/** The first picture in a TIFF, decoded in a worker after its structure and size are checked. */
export async function decodeTiff(bytes: ArrayBuffer, name = 'This TIFF', signal?: AbortSignal): Promise<Pixels> {
  const reply = await codecCall({ op: 'decode-tiff', bytes, maxPixels: MAX_SOFTWARE_PIXELS }, [bytes], signal, DECODE_TIMEOUT_MS);
  return pixelsFrom(reply, name, 'TIFF');
}

/** AVIF at `quality` (0–100), in a worker. */
export async function encodeAvif(pixels: Pixels, quality: number, signal?: AbortSignal): Promise<Uint8Array> {
  const rgba = new Uint8ClampedArray(pixels.data);
  const reply = await codecCall(
    { op: 'encode-avif', width: pixels.width, height: pixels.height, rgba, quality: Math.round(Math.min(100, Math.max(0, quality))) },
    [rgba.buffer],
    signal,
  );
  if ('bytes' in reply) return new Uint8Array(reply.bytes);
  throw new EngineError('CONVERSION_FAILED', `Could not make the AVIF: ${'error' in reply ? reply.error : 'unexpected reply'}`);
}

/** Decode an AVIF the browser can't open itself. The caller checks its header size first. */
export async function decodeAvif(bytes: ArrayBuffer, name = 'This AVIF', signal?: AbortSignal): Promise<Pixels> {
  const reply = await codecCall({ op: 'decode-avif', bytes, maxPixels: MAX_SOFTWARE_PIXELS }, [bytes], signal, DECODE_TIMEOUT_MS);
  return pixelsFrom(reply, name, 'AVIF');
}
