import { EngineError, type BrowserEngine, type ConvertResult } from '../types';
import {
  baseNameOf,
  checkCancelled,
  context2d,
  decodeToCanvas,
  encodeCanvas,
  outputFormatFor,
  parseHexColor,
  RASTER_MIME,
} from './canvas';

/** Text or logo watermark on photos: one corner, the centre, or tiled diagonally. */

export type WatermarkPosition = 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'tiled';

export interface WatermarkLayout {
  /** Rotation of each copy of the text, in radians, around its centre. */
  angle: number;
  /** Centre of each copy of the text, in image pixels. */
  points: { x: number; y: number }[];
}

/** Tiled watermarks run up and to the right at this angle. */
export const TILE_ANGLE = -Math.PI / 6;

/**
 * Where to draw the text. `textW`/`textH` are the measured text box, `margin`
 * the gap to the image edges (corners only), all in image pixels.
 */
export function watermarkLayout(
  width: number,
  height: number,
  textW: number,
  textH: number,
  position: WatermarkPosition,
  margin: number,
): WatermarkLayout {
  const left = margin + textW / 2;
  const right = width - margin - textW / 2;
  const top = margin + textH / 2;
  const bottom = height - margin - textH / 2;
  switch (position) {
    case 'top-left':
      return { angle: 0, points: [{ x: left, y: top }] };
    case 'top-right':
      return { angle: 0, points: [{ x: right, y: top }] };
    case 'bottom-left':
      return { angle: 0, points: [{ x: left, y: bottom }] };
    case 'bottom-right':
      return { angle: 0, points: [{ x: right, y: bottom }] };
    case 'tiled': {
      const stepX = textW + Math.max(textH * 2, textW * 0.5);
      const stepY = textH * 3;
      const reach = Math.hypot(width, height) / 2 + Math.max(textW, textH);
      const cos = Math.cos(TILE_ANGLE);
      const sin = Math.sin(TILE_ANGLE);
      const points: { x: number; y: number }[] = [];
      let row = 0;
      for (let v = -reach; v <= reach; v += stepY, row++) {
        const shift = row % 2 ? stepX / 2 : 0;
        for (let u = -reach + shift; u <= reach; u += stepX) {
          const x = width / 2 + u * cos - v * sin;
          const y = height / 2 + u * sin + v * cos;
          // Keep copies that reach into the image at all.
          if (x >= -textW / 2 && x <= width + textW / 2 && y >= -textW / 2 && y <= height + textW / 2) {
            points.push({ x, y });
          }
        }
      }
      return { angle: TILE_ANGLE, points };
    }
    case 'center':
    default:
      return { angle: 0, points: [{ x: width / 2, y: height / 2 }] };
  }
}

const COLORS: Record<string, string> = {
  white: '#ffffff',
  black: '#000000',
  gray: '#808080',
  red: '#dc2626',
};

const POSITIONS = new Set<WatermarkPosition>(['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'tiled']);

export function watermarkColor(choice: string, custom: string): string {
  if (choice === 'custom') {
    const hex = parseHexColor(custom);
    if (!hex) throw new EngineError('INVALID_OPTIONS', `"${custom}" isn't a colour. Use a hex code such as #ff8800.`);
    return hex;
  }
  return COLORS[choice] ?? '#ffffff';
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export const watermarkEngine: BrowserEngine = {
  id: 'image-watermark',
  async run(files, options, targetFormat, ctx) {
    const useLogo = options.mark === 'logo';
    const text = String(options.text ?? '').trim();
    if (!useLogo && !text) throw new EngineError('INVALID_OPTIONS', 'Type the text for the watermark.');
    let logo: ImageBitmap | undefined;
    if (useLogo) {
      const { loadLogo } = await import('../logoImage');
      logo = await loadLogo(options.logo);
    }
    const logoPct = Math.min(100, Math.max(2, Number(options.logoScale ?? 20))) / 100;
    const position = POSITIONS.has(options.position as WatermarkPosition)
      ? (options.position as WatermarkPosition)
      : 'bottom-right';
    const sizePct = Math.min(40, Math.max(1, Number(options.size ?? 5)));
    const opacity = Math.min(100, Math.max(1, Number(options.opacity ?? 50))) / 100;
    const marginPct = Math.min(30, Math.max(0, Number(options.margin ?? 3)));
    const color = watermarkColor(String(options.color ?? 'white'), String(options.customColor ?? ''));

    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx);
      const canvas = await decodeToCanvas(file);
      const { width, height } = canvas;
      const c2d = context2d(canvas);
      const short = Math.min(width, height);
      const margin = (short * marginPct) / 100;
      if (logo) {
        // Logo width is a share of the image width, kept inside the margins.
        let logoW = width * logoPct;
        if (position !== 'tiled') logoW = Math.min(logoW, Math.max(1, width - margin * 2));
        let logoH = (logoW * logo.height) / logo.width;
        if (position !== 'tiled' && logoH > height - margin * 2) {
          logoH = Math.max(1, height - margin * 2);
          logoW = (logoH * logo.width) / logo.height;
        }
        const layout = watermarkLayout(width, height, logoW, logoH, position, margin);
        c2d.save();
        c2d.globalAlpha = opacity;
        c2d.imageSmoothingQuality = 'high';
        for (const p of layout.points) {
          c2d.setTransform(1, 0, 0, 1, 0, 0);
          c2d.translate(p.x, p.y);
          c2d.rotate(layout.angle);
          c2d.drawImage(logo, -logoW / 2, -logoH / 2, logoW, logoH);
        }
        c2d.restore();
        const format = outputFormatFor(file.name, targetFormat);
        const blob = await encodeCanvas(canvas, format);
        results.push({ filename: `${baseNameOf(file.name)}_watermarked.${format}`, blob, mime: RASTER_MIME[format], sizeBytes: blob.size });
        ctx.onProgress(Math.round(((i + 1) / files.length) * 100));
        continue;
      }
      let fontPx = Math.max(6, (short * sizePct) / 100);
      c2d.font = `600 ${fontPx}px ${FONT}`;
      let textW = c2d.measureText(text).width;
      // A single copy must fit inside the margins.
      const room = width - margin * 2;
      if (position !== 'tiled' && textW > room && room > 0) {
        fontPx = Math.max(6, (fontPx * room) / textW);
        c2d.font = `600 ${fontPx}px ${FONT}`;
        textW = c2d.measureText(text).width;
      }
      const textH = fontPx;
      const layout = watermarkLayout(width, height, textW, textH, position, margin);
      c2d.save();
      c2d.globalAlpha = opacity;
      c2d.fillStyle = color;
      c2d.textAlign = 'center';
      c2d.textBaseline = 'middle';
      for (const p of layout.points) {
        c2d.setTransform(1, 0, 0, 1, 0, 0);
        c2d.translate(p.x, p.y);
        c2d.rotate(layout.angle);
        c2d.fillText(text, 0, 0);
      }
      c2d.restore();

      const format = outputFormatFor(file.name, targetFormat);
      const blob = await encodeCanvas(canvas, format);
      results.push({
        filename: `${baseNameOf(file.name)}_watermarked.${format}`,
        blob,
        mime: RASTER_MIME[format],
        sizeBytes: blob.size,
      });
      ctx.onProgress(Math.round(((i + 1) / files.length) * 100));
    }
    logo?.close();
    return results;
  },
};
