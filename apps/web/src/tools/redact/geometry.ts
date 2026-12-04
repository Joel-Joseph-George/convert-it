/**
 * Geometry for Redact image: areas are rectangles in source-image pixels.
 * Pure functions, so they're easy to test.
 */

export type RedactEffect = 'blur' | 'pixelate' | 'black';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RedactArea extends Rect {
  id: number;
  effect: RedactEffect;
}

export type Corner = 'nw' | 'ne' | 'sw' | 'se';

export function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

/** Smallest area side, in image pixels. */
export function minSide(width: number, height: number): number {
  return Math.max(4, Math.round(Math.min(width, height) / 100));
}

/** Arrow-key step: about 1% of the image, at least one pixel. */
export function keyboardStep(width: number, height: number): number {
  return Math.max(1, Math.round(Math.max(width, height) / 100));
}

/** Keep a rect inside the image and at least `min` on each side. */
export function clampRect(r: Rect, width: number, height: number, min = minSide(width, height)): Rect {
  const w = clamp(r.w, Math.min(min, width), width);
  const h = clamp(r.h, Math.min(min, height), height);
  return { x: clamp(r.x, 0, width - w), y: clamp(r.y, 0, height - h), w, h };
}

export function moveRect(r: Rect, dx: number, dy: number, width: number, height: number): Rect {
  return { ...r, x: clamp(r.x + dx, 0, width - r.w), y: clamp(r.y + dy, 0, height - r.h) };
}

/** Grow or shrink from the top-left corner (keyboard resize). */
export function resizeRect(r: Rect, dw: number, dh: number, width: number, height: number): Rect {
  const min = minSide(width, height);
  return {
    ...r,
    w: clamp(r.w + dw, Math.min(min, width - r.x), width - r.x),
    h: clamp(r.h + dh, Math.min(min, height - r.y), height - r.y),
  };
}

/** Drag a corner; the opposite corner stays put. */
export function dragCorner(corner: Corner, start: Rect, dx: number, dy: number, width: number, height: number): Rect {
  const min = minSide(width, height);
  const right = start.x + start.w;
  const bottom = start.y + start.h;
  let x0 = corner.includes('w') ? clamp(start.x + dx, 0, right - min) : start.x;
  let x1 = corner.includes('e') ? clamp(right + dx, start.x + min, width) : right;
  let y0 = corner.includes('n') ? clamp(start.y + dy, 0, bottom - min) : start.y;
  let y1 = corner.includes('s') ? clamp(bottom + dy, start.y + min, height) : bottom;
  x0 = Math.max(0, x0);
  y0 = Math.max(0, y0);
  x1 = Math.min(width, x1);
  y1 = Math.min(height, y1);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The rect between two points (any order), inside the image. */
export function rectFromPoints(ax: number, ay: number, bx: number, by: number, width: number, height: number): Rect {
  const x0 = clamp(Math.min(ax, bx), 0, width);
  const y0 = clamp(Math.min(ay, by), 0, height);
  const x1 = clamp(Math.max(ax, bx), 0, width);
  const y1 = clamp(Math.max(ay, by), 0, height);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Where "Add area" puts a new box: 30% of the image, centred, each next one
 * shifted down and right a little so they don't stack exactly.
 */
export function defaultArea(width: number, height: number, existing: number): Rect {
  const w = Math.round(width * 0.3);
  const h = Math.round(height * 0.3);
  const shift = (existing % 5) * 0.04;
  return clampRect(
    { x: Math.round((width - w) / 2 + width * shift), y: Math.round((height - h) / 2 + height * shift), w, h },
    width,
    height,
  );
}

/**
 * Size of the pixel blocks (pixelate) and of the blur, in image pixels: big
 * enough that text and faces can't be read back, never more than the area.
 */
export function blockSize(imageW: number, imageH: number, area: Rect): number {
  const base = Math.max(8, Math.round(Math.max(imageW, imageH) / 60));
  return Math.max(2, Math.min(base, Math.floor(Math.min(area.w, area.h) / 2) || 2));
}

/** Rounded to whole pixels and clipped to the image, for drawing. */
export function pixelRect(r: Rect, width: number, height: number): Rect {
  const x0 = clamp(Math.floor(r.x), 0, width);
  const y0 = clamp(Math.floor(r.y), 0, height);
  const x1 = clamp(Math.ceil(r.x + r.w), 0, width);
  const y1 = clamp(Math.ceil(r.y + r.h), 0, height);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function scaleRect(r: Rect, s: number): Rect {
  return { x: r.x * s, y: r.y * s, w: r.w * s, h: r.h * s };
}

export const EFFECT_LABELS: Record<RedactEffect, string> = {
  blur: 'Blur',
  pixelate: 'Pixelate',
  black: 'Black box',
};

/** Save in the photo's own format where the browser can write it (HEIC and AVIF become JPG). */
export function originalFormat(name: string): 'jpg' | 'png' | 'webp' {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'png' || ext === 'gif' || ext === 'bmp') return 'png';
  if (ext === 'webp') return 'webp';
  return 'jpg';
}
