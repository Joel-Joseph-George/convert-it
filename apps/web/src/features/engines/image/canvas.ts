import { EngineError, type ConvertContext, type ConvertResult } from '../types';
import { checkInputSize } from './limits';

/**
 * Canvas helpers shared by the image tools in this folder (watermark, favicon,
 * ICO, signature). Decoding goes through the image editor's `decodeImage`, so
 * HEIC photos open and EXIF rotation is applied. Anything drawn on a canvas and
 * encoded again carries no EXIF, GPS or XMP metadata.
 */

export type RasterFormat = 'jpg' | 'png' | 'webp';

export const RASTER_MIME: Record<RasterFormat, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** The format to save in: the one picked, or for "same" the input's own (JPG for HEIC and the rest). */
export function outputFormatFor(fileName: string, target: string): RasterFormat {
  const wanted = (target === 'same' ? (fileName.split('.').pop() ?? '') : target).toLowerCase();
  if (wanted === 'png') return 'png';
  if (wanted === 'webp') return 'webp';
  return 'jpg';
}

export function baseNameOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name || 'image';
}

export function checkCancelled(ctx: ConvertContext): void {
  if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
}

/** Decode a photo into a canvas, upright. */
export async function decodeToCanvas(file: File): Promise<HTMLCanvasElement> {
  await checkInputSize(file);
  const { decodeImage } = await import('@/tools/image-editor/render');
  try {
    return await decodeImage(file);
  } catch (err) {
    throw new EngineError('FILE_CORRUPT', `Could not open ${file.name}: ${(err as Error).message}`);
  }
}

export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function context2d(canvas: HTMLCanvasElement, readBack = false): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', readBack ? { willReadFrequently: true } : undefined);
  if (!ctx) throw new EngineError('CONVERSION_FAILED', 'Canvas is unavailable in this browser.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/** Encode a canvas. JPG gets a white background, since it can't be transparent. */
export async function encodeCanvas(canvas: HTMLCanvasElement, format: RasterFormat, quality = 0.92): Promise<Blob> {
  let source = canvas;
  if (format === 'jpg') {
    source = makeCanvas(canvas.width, canvas.height);
    const ctx = context2d(source);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, source.width, source.height);
    ctx.drawImage(canvas, 0, 0);
  }
  const mime = RASTER_MIME[format];
  const blob = await new Promise<Blob | null>((resolve) =>
    source.toBlob(resolve, mime, format === 'png' ? undefined : quality),
  );
  if (!blob) throw new EngineError('CONVERSION_FAILED', 'The browser could not encode this image.');
  if (blob.type && blob.type !== mime) {
    throw new EngineError('UNSUPPORTED_FILE_TYPE', `This browser can't create ${format.toUpperCase()} files. Pick another format.`);
  }
  return blob;
}

/** Resize in halving steps (sharper than one big drawImage). */
export function resizeCanvas(src: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
  let stage = src;
  while (stage.width / 2 >= width && stage.height / 2 >= height) {
    const half = makeCanvas(stage.width / 2, stage.height / 2);
    context2d(half).drawImage(stage, 0, 0, half.width, half.height);
    stage = half;
  }
  const out = makeCanvas(width, height);
  context2d(out).drawImage(stage, 0, 0, out.width, out.height);
  return out;
}

/** "#abc" or "#aabbcc" (with or without #), normalised to "#aabbcc"; null if it isn't a hex colour. */
export function parseHexColor(value: string): string | null {
  const hex = value.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return `#${hex
      .split('')
      .map((c) => c + c)
      .join('')
      .toLowerCase()}`;
  }
  if (/^[0-9a-f]{6}$/i.test(hex)) return `#${hex.toLowerCase()}`;
  return null;
}

const NAMED_COLORS: Record<string, string | null> = {
  transparent: null,
  white: '#ffffff',
  black: '#000000',
};

/**
 * A colour from a "white / black / transparent / custom" choice: the hex code
 * for custom (refused when it isn't one), null for transparent.
 */
export function chosenColor(choice: string, custom: string, label = 'Background colour'): string | null {
  if (choice === 'custom') {
    const hex = parseHexColor(custom);
    if (!hex) throw new EngineError('INVALID_OPTIONS', `${label}: "${custom}" isn't a colour. Use a hex code such as #0f172a.`);
    return hex;
  }
  return choice in NAMED_COLORS ? (NAMED_COLORS[choice] ?? null) : '#ffffff';
}

/** "#aabbcc" to [r, g, b]. */
export function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Encode a canvas as a result file. */
export async function canvasResult(canvas: HTMLCanvasElement, format: RasterFormat, filename: string): Promise<ConvertResult> {
  const blob = await encodeCanvas(canvas, format);
  return { filename, blob, mime: RASTER_MIME[format], sizeBytes: blob.size };
}
