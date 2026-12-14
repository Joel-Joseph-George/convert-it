import { MAX_OUTPUT_PIXELS, MAX_OUTPUT_SIDE } from './limits';

/**
 * Resize Image settings: by percentage, or to pixels with the aspect ratio
 * locked or not. Shared by the options UI (main panel and chained steps), the
 * Convert button's check and the engine, so all three agree.
 */

export type ResizeMode = 'percentage' | 'pixels';
export type ResizeSide = 'width' | 'height';

export interface ResizeSettings {
  mode: ResizeMode;
  percentage: number;
  width: number;
  height: number;
  lockAspect: boolean;
  /** With the lock on, the side the user typed last: it is kept and the other follows each image's shape. */
  anchor: ResizeSide;
}

type Options = Record<string, string | number | boolean | undefined>;

export function readResizeSettings(options: Options): ResizeSettings {
  return {
    mode: options.mode === 'pixels' ? 'pixels' : 'percentage',
    percentage: Number(options.percentage ?? 50),
    width: Number(options.width ?? 0),
    height: Number(options.height ?? 0),
    lockAspect: options.lockAspect !== false,
    anchor: options.anchor === 'height' ? 'height' : 'width',
  };
}

function sideProblem(label: string, value: number): string | null {
  if (!Number.isFinite(value) || value === 0) return `Enter a ${label.toLowerCase()} in pixels.`;
  if (value < 0) return `${label} must be more than 0.`;
  if (!Number.isInteger(value)) return `${label} must be a whole number of pixels.`;
  if (value > MAX_OUTPUT_SIDE) return `${label} can be at most ${MAX_OUTPUT_SIDE.toLocaleString('en')} pixels.`;
  return null;
}

/** What's wrong with the settings, in words for the user; null when they can run. */
export function resizeProblem(options: Options): string | null {
  const s = readResizeSettings(options);
  if (s.mode === 'percentage') {
    if (!Number.isFinite(s.percentage) || s.percentage <= 0) return 'Pick a scale above 0%.';
    if (s.percentage > 1000) return 'Pick a scale of at most 1000%.';
    return null;
  }
  if (s.lockAspect) {
    return s.anchor === 'height' ? sideProblem('Height', s.height) : sideProblem('Width', s.width);
  }
  const problem = sideProblem('Width', s.width) ?? sideProblem('Height', s.height);
  if (problem) return problem;
  if (s.width * s.height > MAX_OUTPUT_PIXELS) return `${s.width} × ${s.height} is over 40 megapixels. Pick a smaller size.`;
  return null;
}

/** The other side for a locked aspect ratio (width ÷ height), at least 1 pixel. */
export function pairedSide(changed: ResizeSide, value: number, aspect: number): number {
  if (!(aspect > 0) || !(value > 0)) return 0;
  return Math.max(1, Math.round(changed === 'width' ? value / aspect : value * aspect));
}

/** The size one image is resized to. */
export function resizeTarget(width: number, height: number, settings: ResizeSettings): { width: number; height: number } {
  if (settings.mode === 'percentage') {
    const k = settings.percentage / 100;
    return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
  }
  if (!settings.lockAspect) return { width: settings.width, height: settings.height };
  const aspect = width / height;
  return settings.anchor === 'height'
    ? { width: pairedSide('height', settings.height, aspect), height: settings.height }
    : { width: settings.width, height: pairedSide('width', settings.width, aspect) };
}

/** "1200 × 800 px → 600 × 400 px". */
export function describeResize(width: number, height: number, settings: ResizeSettings): string {
  const out = resizeTarget(width, height, settings);
  return `${width} × ${height} px → ${out.width} × ${out.height} px`;
}
