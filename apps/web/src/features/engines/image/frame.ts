import { EngineError, type BrowserEngine, type ConvertResult } from '../types';
import {
  baseNameOf,
  canvasResult,
  checkCancelled,
  chosenColor,
  context2d,
  decodeToCanvas,
  makeCanvas,
  type RasterFormat,
} from './canvas';
import { fitScale } from './limits';
import type { Rect } from './stitch';

/** A border, rounded corners or a circle crop, with an optional border around the shape. */

export type FrameStyle = 'border' | 'rounded' | 'circle';

export interface FrameGeometry {
  width: number;
  height: number;
  /** The part of the source picture that is shown. */
  crop: Rect;
  /** Border thickness, in output pixels. */
  border: number;
  /** Corner radius of the outer shape and of the picture inside the border. */
  outerRadius: number;
  innerRadius: number;
}

/**
 * Sizes for a picture of `width` × `height`. `borderPct` is the border as a
 * share of the shorter side; `radiusPct` the corner radius as a share of half
 * the shorter side (100 makes the short sides fully round).
 */
export function frameGeometry(width: number, height: number, style: FrameStyle, borderPct: number, radiusPct: number): FrameGeometry {
  if (!(width > 0 && height > 0)) throw new EngineError('FILE_CORRUPT', 'The image is empty.');
  const crop: Rect =
    style === 'circle'
      ? (() => {
          const side = Math.min(width, height);
          return { x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), w: side, h: side };
        })()
      : { x: 0, y: 0, w: width, h: height };
  const short = Math.min(crop.w, crop.h);
  const border = Math.round((Math.min(25, Math.max(0, borderPct)) / 100) * short);
  const outW = crop.w + border * 2;
  const outH = crop.h + border * 2;
  const half = Math.min(outW, outH) / 2;
  let outerRadius = 0;
  if (style === 'circle') outerRadius = half;
  else if (style === 'rounded') outerRadius = (Math.min(100, Math.max(0, radiusPct)) / 100) * half;
  return { width: outW, height: outH, crop, border, outerRadius, innerRadius: Math.max(0, outerRadius - border) };
}

/** A rounded rectangle path (drawn by hand: older Safari has no roundRect). */
export function roundedRectPath(c2d: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  c2d.beginPath();
  c2d.moveTo(x + radius, y);
  c2d.lineTo(x + w - radius, y);
  c2d.arcTo(x + w, y, x + w, y + radius, radius);
  c2d.lineTo(x + w, y + h - radius);
  c2d.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  c2d.lineTo(x + radius, y + h);
  c2d.arcTo(x, y + h, x, y + h - radius, radius);
  c2d.lineTo(x, y + radius);
  c2d.arcTo(x, y, x + radius, y, radius);
  c2d.closePath();
}

const STYLES = new Set<FrameStyle>(['border', 'rounded', 'circle']);
const FORMATS = new Set<RasterFormat>(['png', 'jpg', 'webp']);

export const frameEngine: BrowserEngine = {
  id: 'image-frame',
  async run(files, options, targetFormat, ctx) {
    const style = STYLES.has(options.style as FrameStyle) ? (options.style as FrameStyle) : 'rounded';
    const borderPct = Number(options.borderWidth ?? 0);
    if (style === 'border' && !(borderPct > 0)) {
      throw new EngineError('INVALID_OPTIONS', 'Set a border width above 0.');
    }
    const borderColor = chosenColor(String(options.borderColor ?? 'white'), String(options.customBorderColor ?? ''), 'Border colour') ?? '#ffffff';
    const format: RasterFormat = FORMATS.has(targetFormat as RasterFormat) ? (targetFormat as RasterFormat) : 'png';
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx);
      const source = await decodeToCanvas(file);
      const geo = frameGeometry(source.width, source.height, style, borderPct, Number(options.radius ?? 10));
      const k = fitScale(geo.width, geo.height);
      const out = makeCanvas(geo.width * k, geo.height * k);
      const c2d = context2d(out);
      c2d.scale(k, k);
      if (geo.border > 0) {
        c2d.fillStyle = borderColor;
        roundedRectPath(c2d, 0, 0, geo.width, geo.height, geo.outerRadius);
        c2d.fill();
      }
      c2d.save();
      roundedRectPath(c2d, geo.border, geo.border, geo.crop.w, geo.crop.h, geo.innerRadius);
      c2d.clip();
      c2d.drawImage(source, geo.crop.x, geo.crop.y, geo.crop.w, geo.crop.h, geo.border, geo.border, geo.crop.w, geo.crop.h);
      c2d.restore();
      results.push(await canvasResult(out, format, `${baseNameOf(file.name)}_${style}.${format}`));
      ctx.onProgress(Math.round(((i + 1) / files.length) * 100));
    }
    return results;
  },
};
