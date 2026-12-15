import { BrowserEngine, ConvertContext, ConvertResult, EngineError } from './types';
import { readResizeSettings, resizeProblem, resizeTarget } from './image/resize';
import { checkInputSize, checkOutputSize } from './image/limits';
import {
  decodeAvif,
  decodeTiff,
  encodeAvif,
  encodeBmp,
  encodeGif,
  isAvif,
  isHeic,
  isTiff,
  type Pixels,
} from './image/formats';

function getMimeFromFormat(format: string): string {
  switch (format.toLowerCase()) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'avif':
      return 'image/avif';
    case 'gif':
      return 'image/gif';
    case 'bmp':
      return 'image/bmp';
    case 'tif':
    case 'tiff':
      return 'image/tiff';
    case 'heic':
    case 'heif':
      return 'image/heic';
    default:
      return 'image/png';
  }
}

const COMPRESSION_QUALITY: Record<string, number> = { low: 0.9, balanced: 0.75, high: 0.55 };

/**
 * Encode under `maxBytes`: binary-search the quality (JPG/WebP), then shrink
 * the image in 15% steps if even low quality (or lossless PNG) is too big.
 * Returns the smallest attempt if the target can't be reached.
 */
export async function encodeToSize(
  source: CanvasImageSource,
  width: number,
  height: number,
  mime: string,
  maxBytes: number
): Promise<{ blob: Blob; metTarget: boolean }> {
  const render = async (w: number, h: number, quality: number): Promise<Blob> => {
    const canvas = new OffscreenCanvas(w, h);
    const c2d = canvas.getContext('2d');
    if (!c2d) throw new EngineError('CONVERSION_FAILED', 'Failed to create 2D canvas context.');
    if (mime === 'image/jpeg') {
      c2d.fillStyle = '#FFFFFF';
      c2d.fillRect(0, 0, w, h);
    }
    c2d.drawImage(source, 0, 0, w, h);
    return canvas.convertToBlob({ type: mime, quality });
  };
  const lossy = mime !== 'image/png';
  let smallest: Blob | null = null;
  let w = width;
  let h = height;
  for (let step = 0; step < 12; step++) {
    if (!lossy) {
      const blob = await render(w, h, 1);
      if (blob.size <= maxBytes) return { blob, metTarget: true };
      if (!smallest || blob.size < smallest.size) smallest = blob;
    } else {
      let lo = 0.1;
      let hi = 0.92;
      let best: Blob | null = null;
      for (let i = 0; i < 7; i++) {
        const q = (lo + hi) / 2;
        const blob = await render(w, h, q);
        if (blob.size <= maxBytes) {
          best = blob;
          lo = q;
        } else {
          hi = q;
          if (!smallest || blob.size < smallest.size) smallest = blob;
        }
      }
      if (best) return { blob: best, metTarget: true };
    }
    if (w <= 16 || h <= 16) break;
    w = Math.max(1, Math.round(w * 0.85));
    h = Math.max(1, Math.round(h * 0.85));
  }
  if (!smallest) throw new EngineError('CONVERSION_FAILED', 'Could not encode this image.');
  return { blob: smallest, metTarget: false };
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

function isSvg(file: File): boolean {
  return file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
}

/** SVGs can't go through createImageBitmap, so load them through an <img>. */
async function decodeSvg(file: File): Promise<Decoded> {
  const text = await file.text();
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    let width = img.naturalWidth;
    let height = img.naturalHeight;
    if (!width || !height) {
      // No width/height attributes: fall back to the viewBox, then a sensible default.
      const vb = text.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
      width = vb ? Number(vb[1]) : 512;
      height = vb ? Number(vb[2]) : 512;
    }
    return { source: img, width, height, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new EngineError('FILE_CORRUPT', `Could not read SVG ${file.name}.`);
  }
}

async function fromPixels(pixels: Pixels): Promise<Decoded> {
  const bitmap = await createImageBitmap(new ImageData(pixels.data, pixels.width, pixels.height));
  return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
}

/** HEIC to PNG with heic2any, for browsers that can't open HEIC themselves. */
async function heicToPng(file: File): Promise<Blob> {
  const mod = await import('heic2any');
  const heic2any = mod.default || mod;
  const out = await heic2any({ blob: file, toType: 'image/png' });
  const first = Array.isArray(out) ? out[0] : out;
  if (!first) throw new Error('empty');
  return first;
}

async function decode(file: File, signal?: AbortSignal): Promise<Decoded> {
  if (isSvg(file)) return decodeSvg(file);
  // The size check reads PNG, JPEG, GIF, WebP, BMP, TIFF, HEIC and AVIF headers.
  await checkInputSize(file);
  if (isTiff(file)) return fromPixels(await decodeTiff(await file.arrayBuffer(), file.name, signal));
  try {
    // Safari opens HEIC itself, and most browsers AVIF.
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    // Fall through to a decoder of our own.
  }
  try {
    if (isHeic(file)) {
      const bitmap = await createImageBitmap(await heicToPng(file));
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    }
    if (isAvif(file)) return await fromPixels(await decodeAvif(await file.arrayBuffer(), file.name, signal));
  } catch (err) {
    if (err instanceof EngineError) throw err;
  }
  throw new EngineError('FILE_CORRUPT', `Could not decode image ${file.name}.`);
}

/** Formats encoded here rather than by the browser's canvas. */
async function encodeOwn(
  c2d: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  width: number,
  height: number,
  format: string,
  quality: number,
  signal?: AbortSignal,
): Promise<Blob | null> {
  if (format !== 'avif' && format !== 'gif' && format !== 'bmp') return null;
  const pixels: Pixels = { width, height, data: c2d.getImageData(0, 0, width, height).data };
  const mime = getMimeFromFormat(format);
  let bytes: Uint8Array;
  if (format === 'bmp') bytes = encodeBmp(pixels);
  else if (format === 'gif') bytes = await encodeGif(pixels);
  else bytes = await encodeAvif(pixels, quality * 100, signal);
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime });
}

/**
 * The format "Keep original format" saves in. Browsers can't write HEIC or
 * TIFF, so HEIC photos become JPG and TIFF images PNG (both keep the look).
 */
export function sameFormat(name: string): string {
  const ext = name.includes('.') ? (name.split('.').pop() ?? '').toLowerCase() : '';
  if (ext === 'heic' || ext === 'heif') return 'jpg';
  if (ext === 'tif' || ext === 'tiff' || ext === '') return 'png';
  return ext;
}

/** Refuse an output too large to make, freeing the decoded picture first. */
function checkSize(width: number, height: number, decoded: Decoded): void {
  try {
    checkOutputSize(width, height);
  } catch (err) {
    decoded.close();
    throw err;
  }
}

export const imageEngine: BrowserEngine = {
  id: 'image-engine',
  async run(
    files: File[],
    options: Record<string, string | number | boolean>,
    targetFormat: string,
    ctx: ConvertContext
  ): Promise<ConvertResult[]> {
    const results: ConvertResult[] = [];
    const total = files.length;

    const compressionLevel =
      typeof options.compressionLevel === 'string'
        ? options.compressionLevel
        : ctx.toolId === 'image-compress'
          ? 'balanced'
          : undefined;
    const rawQuality = options.quality ?? 85;
    const qualityNum = compressionLevel
      ? (COMPRESSION_QUALITY[compressionLevel] ?? COMPRESSION_QUALITY.balanced ?? 0.75)
      : Math.min(100, Math.max(10, Number(rawQuality))) / 100;
    const resizeWidth = Number(options.resize || 0);
    const scalePercentage = Number(options.percentage || 100);
    const scaleMultiplier = Number(options.scale || 1);
    // Resize Image in pixels mode: exact sizes, or one side with each image's own shape.
    const pixelResize = options.mode === 'pixels' ? readResizeSettings(options) : null;
    if (pixelResize) {
      const problem = resizeProblem(options);
      if (problem) throw new EngineError('INVALID_OPTIONS', problem);
    }

    for (let i = 0; i < total; i++) {
      if (ctx.signal?.aborted) {
        throw new EngineError('CONVERSION_CANCELLED', 'Operation was cancelled.');
      }

      const file = files[i];
      if (!file) continue;

      const baseName = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
      const effectiveFormat = targetFormat === 'same' ? sameFormat(file.name) : targetFormat;
      const targetMime = getMimeFromFormat(effectiveFormat);

      try {
        const bitmap = await decode(file, ctx.signal);

        let targetWidth = bitmap.width;
        let targetHeight = bitmap.height;

        if (pixelResize) {
          ({ width: targetWidth, height: targetHeight } = resizeTarget(targetWidth, targetHeight, pixelResize));
          checkSize(targetWidth, targetHeight, bitmap);
        } else if (resizeWidth > 0 && targetWidth > 0) {
          const ratio = targetHeight / targetWidth;
          targetWidth = options.onlyShrink ? Math.min(targetWidth, resizeWidth) : resizeWidth;
          targetHeight = Math.max(1, Math.round(targetWidth * ratio));
        } else if (scalePercentage !== 100 && scalePercentage > 0) {
          targetWidth = Math.max(1, Math.round(targetWidth * (scalePercentage / 100)));
          targetHeight = Math.max(1, Math.round(targetHeight * (scalePercentage / 100)));
          if (scalePercentage > 100) checkSize(targetWidth, targetHeight, bitmap);
        } else if (scaleMultiplier > 1) {
          targetWidth = Math.round(targetWidth * scaleMultiplier);
          targetHeight = Math.round(targetHeight * scaleMultiplier);
        }

        // Draw to Canvas
        let blob: Blob | null = null;
        const targetKB = Number(options.targetKB);

        if (compressionLevel === 'target' && targetKB > 0 && typeof OffscreenCanvas !== 'undefined') {
          const encoded = await encodeToSize(bitmap.source, targetWidth, targetHeight, targetMime, targetKB * 1024);
          blob = encoded.blob;
          if (!encoded.metTarget) {
            bitmap.close();
            throw new EngineError(
              'CONVERSION_FAILED',
              `Couldn't get ${file.name} under ${targetKB} KB (smallest was ${Math.ceil(encoded.blob.size / 1024)} KB). Try a larger size or WebP/JPG.`
            );
          }
        } else if (typeof OffscreenCanvas !== 'undefined') {
          const offscreen = new OffscreenCanvas(targetWidth, targetHeight);
          const offCtx = offscreen.getContext('2d');
          if (!offCtx) throw new EngineError('CONVERSION_FAILED', 'Failed to create 2D canvas context.');

          // If converting to JPEG, fill white background to prevent black background on transparent PNGs
          if (targetMime === 'image/jpeg') {
            offCtx.fillStyle = '#FFFFFF';
            offCtx.fillRect(0, 0, targetWidth, targetHeight);
          }

          offCtx.drawImage(bitmap.source, 0, 0, targetWidth, targetHeight);
          blob =
            (await encodeOwn(offCtx, targetWidth, targetHeight, effectiveFormat, qualityNum, ctx.signal)) ??
            (await offscreen.convertToBlob({
              type: targetMime,
              quality: qualityNum,
            }));
        } else if (typeof document !== 'undefined') {
          const canvas = document.createElement('canvas');
          canvas.width = targetWidth;
          canvas.height = targetHeight;
          const canvasCtx = canvas.getContext('2d');
          if (!canvasCtx) throw new EngineError('CONVERSION_FAILED', 'Failed to create 2D canvas context.');

          if (targetMime === 'image/jpeg') {
            canvasCtx.fillStyle = '#FFFFFF';
            canvasCtx.fillRect(0, 0, targetWidth, targetHeight);
          }

          canvasCtx.drawImage(bitmap.source, 0, 0, targetWidth, targetHeight);

          blob =
            (await encodeOwn(canvasCtx, targetWidth, targetHeight, effectiveFormat, qualityNum, ctx.signal)) ??
            (await new Promise<Blob | null>((resolve) => {
              canvas.toBlob((b) => resolve(b), targetMime, qualityNum);
            }));
        }

        bitmap.close();

        if (!blob) {
          throw new EngineError(
            'CONVERSION_FAILED',
            `Browser failed to encode image to ${effectiveFormat.toUpperCase()}.`
          );
        }

        // Browsers silently fall back to PNG for formats they can't encode (e.g. AVIF).
        if (blob.type && blob.type !== targetMime) {
          throw new EngineError(
            'UNSUPPORTED_FILE_TYPE',
            `This browser can't create ${effectiveFormat.toUpperCase()} files. Pick another format.`
          );
        }

        // Compressing must never make a file bigger: hand back the original instead. An AVIF
        // re-saved as WebP or JPG can grow too; HEIC, TIFF and BMP stay converted, since few apps open them.
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        const sameType = getMimeFromFormat(ext) === targetMime;
        const keepAvif = ext === 'avif' && !sameType;
        if (compressionLevel && (sameType || keepAvif) && blob.size >= file.size) blob = file;
        const kept = keepAvif && blob === file;

        results.push({
          filename: kept ? file.name : `${baseName}.${effectiveFormat}`,
          blob,
          mime: kept ? 'image/avif' : targetMime,
          sizeBytes: blob.size,
        });

        ctx.onProgress(Math.round(((i + 1) / total) * 100));
      } catch (err) {
        if (err instanceof EngineError) throw err;
        throw new EngineError(
          'CONVERSION_FAILED',
          `Image conversion failed for ${file.name}: ${(err as Error).message}`
        );
      }
    }

    return results;
  },
};
