/**
 * Geometry for Crop & Rotate Video: rotation and flips, crop rectangles and
 * aspect presets, the output size, and the same steps as an ffmpeg filter.
 * Crop rectangles are in pixels of the rotated and flipped picture, which is
 * what the preview shows and the order Mediabunny applies them in.
 */

export type Rotation = 0 | 90 | 180 | 270;

export interface Crop {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TransformOptions {
  /** Clockwise, applied first. */
  rotate: Rotation;
  flipH: boolean;
  flipV: boolean;
  /** In rotated-and-flipped pixels; null keeps the whole picture. */
  crop: Crop | null;
  /** Cap on the shorter side of the output (720 for 720p); null keeps the size. */
  maxShortSide: number | null;
}

/** Aspect presets: width / height, or null for free. */
export const ASPECTS: { id: string; label: string; ratio: number | null }[] = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
];

export const normalizeRotation = (deg: number): Rotation =>
  ((((Math.round(deg / 90) * 90) % 360) + 360) % 360) as Rotation;

/**
 * Mediabunny rotates and then flips horizontally. A vertical flip is a
 * horizontal flip plus half a turn, so any mix becomes one rotation and at
 * most one horizontal flip.
 */
export function composeTransform(
  rotate: Rotation,
  flipH: boolean,
  flipV: boolean,
): { rotate: Rotation; flip: boolean } {
  return { rotate: normalizeRotation(rotate + (flipV ? 180 : 0)), flip: flipH !== flipV };
}

/** Picture size after rotation. */
export function rotatedSize(width: number, height: number, rotate: Rotation): { width: number; height: number } {
  return rotate === 90 || rotate === 270 ? { width: height, height: width } : { width, height };
}

const even = (n: number): number => Math.max(2, 2 * Math.floor(n / 2));
const floorEven = (n: number): number => Math.max(0, 2 * Math.floor(n / 2));

/** Keep a crop inside the frame, at least 16 px, on even pixels (H.264 and VP9 need even sizes). */
export function clampCrop(crop: Crop, frameW: number, frameH: number): Crop {
  const width = Math.min(even(Math.max(crop.width, 16)), even(frameW));
  const height = Math.min(even(Math.max(crop.height, 16)), even(frameH));
  const left = Math.min(floorEven(Math.max(crop.left, 0)), floorEven(frameW - width));
  const top = Math.min(floorEven(Math.max(crop.top, 0)), floorEven(frameH - height));
  return { left, top, width, height };
}

/** The biggest centred crop with the given aspect ratio. */
export function aspectCrop(frameW: number, frameH: number, ratio: number): Crop {
  let width = frameW;
  let height = Math.round(width / ratio);
  if (height > frameH) {
    height = frameH;
    width = Math.round(height * ratio);
  }
  return clampCrop(
    { left: Math.round((frameW - width) / 2), top: Math.round((frameH - height) / 2), width, height },
    frameW,
    frameH,
  );
}

/** Resize a crop while keeping its ratio (for dragging a corner with a preset on). */
export function fitRatio(crop: Crop, ratio: number | null, frameW: number, frameH: number): Crop {
  if (!ratio) return clampCrop(crop, frameW, frameH);
  // Shrink the longer side to match the ratio, then keep it inside the frame.
  const width = Math.min(crop.width / crop.height > ratio ? crop.height * ratio : crop.width, frameW, frameH * ratio);
  const height = width / ratio;
  return clampCrop({ ...crop, width, height }, frameW, frameH);
}

/** Final output size: the crop (or rotated frame), scaled down if its shorter side is over the cap. */
export function outputSize(frameW: number, frameH: number, opts: TransformOptions): { width: number; height: number } {
  const w = opts.crop?.width ?? frameW;
  const h = opts.crop?.height ?? frameH;
  const short = Math.min(w, h);
  const scale = opts.maxShortSide && short > opts.maxShortSide ? opts.maxShortSide / short : 1;
  return { width: even(w * scale), height: even(h * scale) };
}

export const isIdentity = (opts: TransformOptions, frameW: number, frameH: number): boolean =>
  opts.rotate === 0 &&
  !opts.flipH &&
  !opts.flipV &&
  (!opts.crop ||
    (opts.crop.left === 0 && opts.crop.top === 0 && opts.crop.width === frameW && opts.crop.height === frameH)) &&
  !opts.maxShortSide;

/** The same transform as an ffmpeg -vf chain (input is auto-rotated by ffmpeg like by browsers). */
export function ffmpegTransformFilter(frameW: number, frameH: number, opts: TransformOptions): string {
  const { rotate, flip } = composeTransform(opts.rotate, opts.flipH, opts.flipV);
  const steps: string[] = [];
  if (rotate === 90) steps.push('transpose=1');
  else if (rotate === 180) steps.push('hflip', 'vflip');
  else if (rotate === 270) steps.push('transpose=2');
  if (flip) steps.push('hflip');
  if (opts.crop) steps.push(`crop=${opts.crop.width}:${opts.crop.height}:${opts.crop.left}:${opts.crop.top}`);
  const out = outputSize(frameW, frameH, opts);
  steps.push(`scale=${out.width}:${out.height}`);
  return steps.join(',');
}
