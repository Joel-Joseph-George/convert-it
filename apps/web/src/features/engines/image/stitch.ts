import { EngineError, type BrowserEngine } from '../types';
import {
  baseNameOf,
  canvasResult,
  checkCancelled,
  chosenColor,
  context2d,
  decodeToCanvas,
  makeCanvas,
  outputFormatFor,
  resizeCanvas,
} from './canvas';
import { fitScale, MAX_OUTPUT_PIXELS, type PixelSize } from './limits';

/** Combine several images into one: stacked, side by side or in a grid. */

export type StitchDirection = 'vertical' | 'horizontal' | 'grid';
export type StitchAlign = 'start' | 'center' | 'end';

export interface StitchSettings {
  direction: StitchDirection;
  /** Grid columns (grid only). */
  columns: number;
  /** Gap between images, as a percentage of the shared width (or height). */
  gapPct: number;
  /** Scale images to the same width (vertical, grid) or height (horizontal). */
  match: boolean;
  align: StitchAlign;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StitchLayout {
  width: number;
  height: number;
  rects: Rect[];
}

function offset(room: number, size: number, align: StitchAlign): number {
  if (align === 'start') return 0;
  if (align === 'end') return room - size;
  return (room - size) / 2;
}

/** Where each image goes, in output pixels. Images keep their aspect ratio. */
export function stitchLayout(sizes: PixelSize[], settings: StitchSettings): StitchLayout {
  if (sizes.length === 0) throw new EngineError('INVALID_OPTIONS', 'Add at least one image.');
  if (sizes.some((s) => !(s.width > 0 && s.height > 0))) throw new EngineError('FILE_CORRUPT', 'One of the images is empty.');
  const { direction, align } = settings;
  const horizontal = direction === 'horizontal';
  // The shared side: width for stacks and grids, height for rows. Matching scales to the smallest, so nothing is upscaled.
  const sharedOf = (s: PixelSize): number => (horizontal ? s.height : s.width);
  const shared = Math.min(...sizes.map(sharedOf));
  const scaled = sizes.map((s) => {
    if (!settings.match) return { w: s.width, h: s.height };
    const k = shared / sharedOf(s);
    return { w: Math.max(1, Math.round(s.width * k)), h: Math.max(1, Math.round(s.height * k)) };
  });
  const reference = settings.match ? shared : Math.max(...sizes.map(sharedOf));
  const gap = Math.round((Math.min(50, Math.max(0, settings.gapPct)) / 100) * reference);

  if (direction === 'vertical' || horizontal) {
    const cross = Math.max(...scaled.map((s) => (horizontal ? s.h : s.w)));
    const rects: Rect[] = [];
    let along = 0;
    for (const s of scaled) {
      const across = offset(cross, horizontal ? s.h : s.w, align);
      rects.push(horizontal ? { x: along, y: across, w: s.w, h: s.h } : { x: across, y: along, w: s.w, h: s.h });
      along += (horizontal ? s.w : s.h) + gap;
    }
    along -= gap;
    return horizontal ? { width: along, height: cross, rects } : { width: cross, height: along, rects };
  }

  const columns = Math.min(sizes.length, Math.max(1, Math.round(settings.columns) || 1));
  const rows = Math.ceil(sizes.length / columns);
  const cellW = Math.max(...scaled.map((s) => s.w));
  const rowHeights = Array.from({ length: rows }, (_, r) =>
    Math.max(...scaled.slice(r * columns, r * columns + columns).map((s) => s.h)),
  );
  const rects = scaled.map((s, i) => {
    const r = Math.floor(i / columns);
    const c = i % columns;
    const top = rowHeights.slice(0, r).reduce((a, h) => a + h + gap, 0);
    return {
      x: c * (cellW + gap) + offset(cellW, s.w, align),
      y: top + offset(rowHeights[r] ?? 0, s.h, align),
      w: s.w,
      h: s.h,
    };
  });
  return {
    width: columns * cellW + (columns - 1) * gap,
    height: rowHeights.reduce((a, h) => a + h, 0) + (rows - 1) * gap,
    rects,
  };
}

/** The layout scaled down to fit the output limits. */
export function scaleLayout(layout: StitchLayout, k: number): StitchLayout {
  if (k >= 1) return layout;
  return {
    width: Math.max(1, Math.round(layout.width * k)),
    height: Math.max(1, Math.round(layout.height * k)),
    rects: layout.rects.map((r) => ({ x: r.x * k, y: r.y * k, w: Math.max(1, r.w * k), h: Math.max(1, r.h * k) })),
  };
}

const DIRECTIONS = new Set<StitchDirection>(['vertical', 'horizontal', 'grid']);
const ALIGNS = new Set<StitchAlign>(['start', 'center', 'end']);

export const stitchEngine: BrowserEngine = {
  id: 'image-stitch',
  async run(files, options, targetFormat, ctx) {
    if (files.length < 2) throw new EngineError('INVALID_OPTIONS', 'Add two or more images to combine.');
    const settings: StitchSettings = {
      direction: DIRECTIONS.has(options.direction as StitchDirection) ? (options.direction as StitchDirection) : 'vertical',
      columns: Number(options.columns ?? 2),
      gapPct: Number(options.gap ?? 0),
      match: options.match !== false,
      align: ALIGNS.has(options.align as StitchAlign) ? (options.align as StitchAlign) : 'center',
    };
    const background = chosenColor(String(options.background ?? 'white'), String(options.customBackground ?? ''));
    // Each picture is kept at most this big while the others load, so 20 photos don't take gigabytes.
    const keepPixels = Math.max(2_000_000, MAX_OUTPUT_PIXELS * 2 / files.length);
    const canvases: HTMLCanvasElement[] = [];
    const sizes: PixelSize[] = [];
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx);
      const decoded = await decodeToCanvas(file);
      sizes.push({ width: decoded.width, height: decoded.height });
      const k = fitScale(decoded.width, decoded.height, Infinity, keepPixels);
      canvases.push(k < 1 ? resizeCanvas(decoded, decoded.width * k, decoded.height * k) : decoded);
      ctx.onProgress(Math.round(((i + 1) / files.length) * 70));
    }
    const natural = stitchLayout(sizes, settings);
    const layout = scaleLayout(natural, fitScale(natural.width, natural.height));
    const out = makeCanvas(layout.width, layout.height);
    const c2d = context2d(out);
    if (background) {
      c2d.fillStyle = background;
      c2d.fillRect(0, 0, out.width, out.height);
    }
    for (const [i, rect] of layout.rects.entries()) {
      checkCancelled(ctx);
      const source = canvases[i];
      if (!source) continue;
      const w = Math.max(1, Math.round(rect.w));
      const h = Math.max(1, Math.round(rect.h));
      const drawn = w === source.width && h === source.height ? source : resizeCanvas(source, w, h);
      c2d.drawImage(drawn, Math.round(rect.x), Math.round(rect.y));
    }
    const first = files[0]?.name ?? 'images';
    const format = outputFormatFor(first, targetFormat);
    const result = await canvasResult(out, format, `${baseNameOf(first)}_combined.${format}`);
    ctx.onProgress(100);
    return [result];
  },
};
