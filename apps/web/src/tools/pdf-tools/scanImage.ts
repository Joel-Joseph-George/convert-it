import { EngineError } from '@/features/engines/types';
import { checkInputSize } from '@/features/engines/image/limits';
import { heicToJpeg, isHeicFile } from '@/features/engines/pdf/imageInputs';
import { applyScanFilter, quadOutputSize, warpQuad, type Quad, type ScanFilter } from '@/features/engines/pdf/scan';
import { lowMemoryDevice } from './pdfDoc';

/** Photos for Scan to PDF: a working copy of each photo, and the straightened page made from it. */

export type Rotation = 0 | 90 | 180 | 270;

export interface WorkingPhoto {
  /** JPEG of the photo, upright (EXIF orientation applied) and at most WORKING_SIDE pixels long. */
  blob: Blob;
  width: number;
  height: number;
}

/** Longest side of the working copy: enough for a sharp A4 page, small enough for phones. */
export function workingSide(): number {
  return lowMemoryDevice() ? 2400 : 3200;
}

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new EngineError('CONVERSION_FAILED', 'Canvas is unavailable in this browser.');
  return { canvas, ctx };
}

function toJpeg(canvas: HTMLCanvasElement, quality = 0.9): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new EngineError('CONVERSION_FAILED', 'Could not encode the page.'))),
      'image/jpeg',
      quality,
    ),
  );
}

function release(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/** Draw a picture (a photo file or a camera frame) into a working copy. */
async function workingCopy(source: CanvasImageSource, width: number, height: number): Promise<WorkingPhoto> {
  const scale = Math.min(1, workingSide() / Math.max(width, height));
  const { canvas, ctx } = canvasOf(width * scale, height * scale);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await toJpeg(canvas, 0.92);
  const out = { blob, width: canvas.width, height: canvas.height };
  release(canvas);
  return out;
}

/** A photo file as a working copy. HEIC photos are decoded; huge pictures are refused before decoding. */
export async function loadPhoto(file: File): Promise<WorkingPhoto> {
  const input = isHeicFile(file) ? await heicToJpeg(file) : file;
  await checkInputSize(input);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(input, { imageOrientation: 'from-image' });
  } catch {
    throw new EngineError('FILE_CORRUPT', `${file.name} is not a photo this browser can open.`);
  }
  try {
    return await workingCopy(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

/** The current frame of a camera preview as a working copy. */
export async function captureFrame(video: HTMLVideoElement): Promise<WorkingPhoto> {
  if (!video.videoWidth || !video.videoHeight) throw new EngineError('CONVERSION_FAILED', 'The camera isn’t ready yet.');
  return workingCopy(video, video.videoWidth, video.videoHeight);
}

function rotate(canvas: HTMLCanvasElement, rotation: Rotation): HTMLCanvasElement {
  if (rotation === 0) return canvas;
  const turned = rotation === 90 || rotation === 270;
  const { canvas: out, ctx } = canvasOf(turned ? canvas.height : canvas.width, turned ? canvas.width : canvas.height);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  release(canvas);
  return out;
}

/**
 * The straightened page: the part of the photo inside `quad` (fractions)
 * warped to a rectangle at most `maxSide` pixels long, turned and filtered.
 */
export async function processScan(
  photo: WorkingPhoto,
  quad: Quad,
  rotation: Rotation,
  filter: ScanFilter,
  maxSide: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(photo.blob);
  const { canvas: src, ctx: srcCtx } = canvasOf(bitmap.width, bitmap.height);
  srcCtx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pixels = srcCtx.getImageData(0, 0, src.width, src.height);
  const corners = quad.map((p) => ({ x: p.x * src.width, y: p.y * src.height })) as Quad;
  const { width, height } = quadOutputSize(corners, maxSide);
  const warped = warpQuad({ data: pixels.data, width: src.width, height: src.height }, corners, width, height);
  release(src);
  applyScanFilter(warped, filter);
  const { canvas, ctx } = canvasOf(width, height);
  ctx.putImageData(new ImageData(warped.data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  const turned = rotate(canvas, rotation);
  const blob = await toJpeg(turned, filter === 'bw' ? 0.85 : 0.9);
  const out = { blob, width: turned.width, height: turned.height };
  release(turned);
  return out;
}
