import { EngineError, type BrowserEngine, type ConvertResult } from '../types';
import {
  baseNameOf,
  canvasResult,
  checkCancelled,
  chosenColor,
  context2d,
  decodeToCanvas,
  hexToRgb,
  type RasterFormat,
} from './canvas';

/**
 * Remove a white (or other solid) background: pixels close to the background
 * colour become transparent, with a soft band at the edges so cut-outs aren't
 * jagged. By default only background connected to the picture's edges goes,
 * so white inside a logo stays.
 */

export type Rgb = [number, number, number];

/** Largest RGB distance (black to white). */
const MAX_DISTANCE = Math.sqrt(3) * 255;

export interface SolidBackgroundSettings {
  color: Rgb;
  /** 0–100: how far from the colour still counts as background. */
  tolerance: number;
  /** 0–100: width of the soft band at the edges. */
  softness: number;
  /** Only remove background that touches the picture's edges. */
  edgesOnly: boolean;
}

/** The tolerance and soft band as RGB distances. */
export function thresholds(tolerance: number, softness: number): { hard: number; soft: number } {
  const t = Math.min(100, Math.max(0, tolerance)) / 100;
  const s = Math.min(100, Math.max(0, softness)) / 100;
  return { hard: t * 0.5 * MAX_DISTANCE, soft: s * 0.2 * MAX_DISTANCE };
}

/**
 * The background colour: the most common colour along the picture's border
 * (in 32 buckets per channel), averaged.
 */
export function detectBorderColor(data: Uint8ClampedArray, width: number, height: number): Rgb {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  const add = (x: number, y: number): void => {
    const i = (y * width + x) * 4;
    if ((data[i + 3] ?? 0) < 128) return;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bucket.n++;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    buckets.set(key, bucket);
  };
  for (let x = 0; x < width; x++) {
    add(x, 0);
    add(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    add(0, y);
    add(width - 1, y);
  }
  let best: { n: number; r: number; g: number; b: number } | undefined;
  for (const bucket of buckets.values()) if (!best || bucket.n > best.n) best = bucket;
  if (!best) return [255, 255, 255];
  return [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)];
}

/**
 * Make the background transparent, in place. Returns how many pixels changed.
 * Soft pixels also lose the background's tint ("decontamination"), so a logo
 * cut from white doesn't keep a white halo.
 */
export function removeSolidBackground(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  settings: SolidBackgroundSettings,
): number {
  const [br, bg, bb] = settings.color;
  const { hard, soft } = thresholds(settings.tolerance, settings.softness);
  const limit = hard + soft;
  const pixels = width * height;
  const distance = (p: number): number => {
    const i = p * 4;
    const dr = (data[i] ?? 0) - br;
    const dg = (data[i + 1] ?? 0) - bg;
    const db = (data[i + 2] ?? 0) - bb;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  // Which pixels count as background (inside the hard or soft band).
  let isBackground: (p: number) => boolean;
  if (settings.edgesOnly) {
    const reached = new Uint8Array(pixels);
    const stack = new Int32Array(pixels);
    let top = 0;
    const push = (p: number): void => {
      if (reached[p] || distance(p) > limit) return;
      reached[p] = 1;
      stack[top++] = p;
    };
    for (let x = 0; x < width; x++) {
      push(x);
      push((height - 1) * width + x);
    }
    for (let y = 0; y < height; y++) {
      push(y * width);
      push(y * width + width - 1);
    }
    while (top > 0) {
      const p = stack[--top] ?? 0;
      const x = p % width;
      if (x > 0) push(p - 1);
      if (x < width - 1) push(p + 1);
      if (p >= width) push(p - width);
      if (p < pixels - width) push(p + width);
    }
    isBackground = (p) => reached[p] === 1;
  } else {
    isBackground = (p) => distance(p) <= limit;
  }

  let changed = 0;
  for (let p = 0; p < pixels; p++) {
    if (!isBackground(p)) continue;
    const i = p * 4;
    const d = distance(p);
    const keep = d <= hard ? 0 : soft > 0 ? Math.min(1, (d - hard) / soft) : 1;
    const alpha = Math.round((data[i + 3] ?? 255) * keep);
    if (alpha === data[i + 3]) continue;
    changed++;
    if (keep > 0) {
      // Take the background's share out of the colour: c = a·fg + (1 − a)·bg.
      data[i] = Math.round(((data[i] ?? 0) - br * (1 - keep)) / keep);
      data[i + 1] = Math.round(((data[i + 1] ?? 0) - bg * (1 - keep)) / keep);
      data[i + 2] = Math.round(((data[i + 2] ?? 0) - bb * (1 - keep)) / keep);
    }
    data[i + 3] = alpha;
  }
  return changed;
}

export const solidBackgroundEngine: BrowserEngine = {
  id: 'image-solid-background',
  async run(files, options, targetFormat, ctx) {
    const choice = String(options.color ?? 'auto');
    const fixed = choice === 'auto' ? null : chosenColor(choice, String(options.customColor ?? ''), 'Background colour');
    if (choice !== 'auto' && !fixed) throw new EngineError('INVALID_OPTIONS', 'Pick the background colour to remove.');
    const format: RasterFormat = targetFormat === 'webp' ? 'webp' : 'png';
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx);
      const canvas = await decodeToCanvas(file);
      const c2d = context2d(canvas, true);
      const image = c2d.getImageData(0, 0, canvas.width, canvas.height);
      const color = fixed ? hexToRgb(fixed) : detectBorderColor(image.data, canvas.width, canvas.height);
      removeSolidBackground(image.data, canvas.width, canvas.height, {
        color,
        tolerance: Number(options.tolerance ?? 15),
        softness: Number(options.softness ?? 20),
        edgesOnly: options.edgesOnly !== false,
      });
      c2d.putImageData(image, 0, 0);
      results.push(await canvasResult(canvas, format, `${baseNameOf(file.name)}_no-bg.${format}`));
      ctx.onProgress(Math.round(((i + 1) / files.length) * 100));
    }
    return results;
  },
};
