import { EngineError } from '../types';
import { chosenColor, context2d, makeCanvas, resizeCanvas } from './canvas';
import { fitScale } from './limits';
import { PREVIEW_SIDE, canvasToolEngine, type ToolOptions } from './pipeline';
import { SOCIAL_PRESETS, containRect, coverRect } from './social';
import type { Rect } from './stitch';

/**
 * Image extender: fit a whole photo into a Story (9:16), a portrait post
 * (4:5), a square or any ratio, and fill the space around it with a blurred
 * copy of the photo, mirrored edges, colours from its edges or one colour.
 * No AI: every fill is drawn from the photo's own pixels.
 */

export type ExtendFill = 'blur' | 'mirror' | 'edge' | 'solid';
export type ExtendPosition = 'start' | 'center' | 'end';

/** The frame sizes, taken from the Social media image resizer's presets. */
export const EXTEND_SIZES: Record<string, string> = {
  story: 'instagram-story',
  portrait: 'instagram-portrait',
  square: 'instagram-post',
};

/** Shorter side of a custom-ratio picture. */
export const CUSTOM_SHORT_SIDE = 1080;

/** The output size for the chosen frame. */
export function extendSize(options: ToolOptions): { width: number; height: number } {
  const choice = String(options.size ?? 'story');
  if (choice === 'custom') {
    const rw = Number(options.ratioWidth);
    const rh = Number(options.ratioHeight);
    if (!(rw > 0 && rh > 0 && rw <= 100 && rh <= 100)) {
      throw new EngineError('INVALID_OPTIONS', 'Type a ratio between 1 and 100 on each side, such as 9 and 16.');
    }
    const short = CUSTOM_SHORT_SIDE;
    const width = rw >= rh ? (short * rw) / rh : short;
    const height = rw >= rh ? short : (short * rh) / rw;
    // Very long ratios are scaled down to the output limits.
    const k = fitScale(width, height);
    return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
  }
  const preset = SOCIAL_PRESETS.find((p) => p.id === (EXTEND_SIZES[choice] ?? EXTEND_SIZES.story));
  if (!preset) throw new EngineError('INVALID_OPTIONS', 'Pick a size.');
  return { width: preset.width, height: preset.height };
}

/** Where the whole photo goes in the frame: as large as fits, pushed to the start, centre or end of the free space. */
export function placePhoto(srcW: number, srcH: number, outW: number, outH: number, position: ExtendPosition): Rect {
  const box = containRect(srcW, srcH, outW, outH);
  const w = Math.max(1, Math.round(box.w));
  const h = Math.max(1, Math.round(box.h));
  const spaceX = outW - w;
  const spaceY = outH - h;
  const at = (space: number) => (position === 'start' ? 0 : position === 'end' ? space : Math.round(space / 2));
  return { x: at(spaceX), y: at(spaceY), w, h };
}

/**
 * Box blur of RGBA pixels with radius `r`, in place: run three times it is
 * close to a Gaussian blur. Edges repeat the edge pixel.
 */
export function boxBlur(data: Uint8ClampedArray, width: number, height: number, r: number): void {
  if (r < 1 || width < 1 || height < 1) return;
  const tmp = new Float32Array(data.length);
  const span = r * 2 + 1;
  // Horizontal pass into tmp.
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += data[(row + Math.min(width - 1, Math.max(0, k))) * 4 + c] ?? 0;
      for (let x = 0; x < width; x++) {
        tmp[(row + x) * 4 + c] = sum / span;
        const add = Math.min(width - 1, x + r + 1);
        const drop = Math.max(0, x - r);
        sum += (data[(row + add) * 4 + c] ?? 0) - (data[(row + drop) * 4 + c] ?? 0);
      }
    }
  }
  // Vertical pass back into data.
  for (let x = 0; x < width; x++) {
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += tmp[(Math.min(height - 1, Math.max(0, k)) * width + x) * 4 + c] ?? 0;
      for (let y = 0; y < height; y++) {
        data[(y * width + x) * 4 + c] = sum / span;
        const add = Math.min(height - 1, y + r + 1);
        const drop = Math.max(0, y - r);
        sum += (tmp[(add * width + x) * 4 + c] ?? 0) - (tmp[(drop * width + x) * 4 + c] ?? 0);
      }
    }
  }
}

/** Longest side of the small copy the blurred background is made from. */
const BLUR_SIDE = 144;

/** The photo scaled to cover the frame, blurred and a little darker (the usual Story look). */
function drawBlurred(c2d: CanvasRenderingContext2D, photo: HTMLCanvasElement, outW: number, outH: number): void {
  const k = BLUR_SIDE / Math.max(outW, outH);
  const sw = Math.max(1, Math.round(outW * k));
  const sh = Math.max(1, Math.round(outH * k));
  const crop = coverRect(photo.width, photo.height, sw, sh);
  const cropped = makeCanvas(crop.w, crop.h);
  context2d(cropped).drawImage(photo, crop.x, crop.y, crop.w, crop.h, 0, 0, cropped.width, cropped.height);
  const small = resizeCanvas(cropped, sw, sh);
  const s2d = context2d(small, true);
  const image = s2d.getImageData(0, 0, sw, sh);
  const radius = Math.max(1, Math.round(Math.max(sw, sh) * 0.03));
  for (let i = 0; i < 3; i++) boxBlur(image.data, sw, sh, radius);
  s2d.putImageData(image, 0, 0);
  c2d.drawImage(small, 0, 0, outW, outH);
  c2d.fillStyle = 'rgba(0,0,0,0.18)';
  c2d.fillRect(0, 0, outW, outH);
}

/** Copies of the photo, flipped every other time, tiled out from where it sits. */
function drawMirrored(c2d: CanvasRenderingContext2D, photo: HTMLCanvasElement, box: Rect, outW: number, outH: number): void {
  const fromX = -Math.ceil(box.x / box.w);
  const toX = Math.ceil((outW - box.x - box.w) / box.w);
  const fromY = -Math.ceil(box.y / box.h);
  const toY = Math.ceil((outH - box.y - box.h) / box.h);
  for (let kx = fromX; kx <= toX; kx++) {
    for (let ky = fromY; ky <= toY; ky++) {
      if (kx === 0 && ky === 0) continue;
      const flipX = Math.abs(kx) % 2 === 1;
      const flipY = Math.abs(ky) % 2 === 1;
      c2d.save();
      c2d.translate(box.x + kx * box.w + (flipX ? box.w : 0), box.y + ky * box.h + (flipY ? box.h : 0));
      c2d.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      c2d.drawImage(photo, 0, 0, box.w, box.h);
      c2d.restore();
    }
  }
}

/** The average colour of a strip of RGBA pixels. */
export function averageColor(data: Uint8ClampedArray): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = (data[i + 3] ?? 0) / 255;
    r += (data[i] ?? 0) * a;
    g += (data[i + 1] ?? 0) * a;
    b += (data[i + 2] ?? 0) * a;
    n += a;
  }
  if (n === 0) return [255, 255, 255];
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

/** `rgb` moved `amount` (0–1) of the way to black. */
export function darken([r, g, b]: [number, number, number], amount: number): string {
  const k = 1 - amount;
  return `rgb(${Math.round(r * k)}, ${Math.round(g * k)}, ${Math.round(b * k)})`;
}

/** Each free side gets the average colour of the photo's edge next to it, fading a little darker outwards. */
function drawEdgeColors(c2d: CanvasRenderingContext2D, photo: HTMLCanvasElement, box: Rect, outW: number, outH: number): void {
  // One read of the pixels (the canvas was made for drawing, not reading back).
  const all = context2d(photo).getImageData(0, 0, photo.width, photo.height).data;
  const strip = (x: number, y: number, w: number, h: number) => {
    const part = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < h; row++) {
      const from = ((y + row) * photo.width + x) * 4;
      part.set(all.subarray(from, from + w * 4), row * w * 4);
    }
    return averageColor(part);
  };
  const vertical = box.h < outH; // Free space above and below.
  const thick = Math.max(1, Math.round((vertical ? photo.height : photo.width) * 0.03));
  const sides: { color: [number, number, number]; x0: number; y0: number; x1: number; y1: number; rect: Rect }[] = vertical
    ? [
        { color: strip(0, 0, photo.width, thick), x0: 0, y0: box.y, x1: 0, y1: 0, rect: { x: 0, y: 0, w: outW, h: box.y } },
        {
          color: strip(0, photo.height - thick, photo.width, thick),
          x0: 0,
          y0: box.y + box.h,
          x1: 0,
          y1: outH,
          rect: { x: 0, y: box.y + box.h, w: outW, h: outH - box.y - box.h },
        },
      ]
    : [
        { color: strip(0, 0, thick, photo.height), x0: box.x, y0: 0, x1: 0, y1: 0, rect: { x: 0, y: 0, w: box.x, h: outH } },
        {
          color: strip(photo.width - thick, 0, thick, photo.height),
          x0: box.x + box.w,
          y0: 0,
          x1: outW,
          y1: 0,
          rect: { x: box.x + box.w, y: 0, w: outW - box.x - box.w, h: outH },
        },
      ];
  for (const side of sides) {
    if (side.rect.w <= 0 || side.rect.h <= 0) continue;
    const g = c2d.createLinearGradient(side.x0, side.y0, side.x1, side.y1);
    g.addColorStop(0, darken(side.color, 0));
    g.addColorStop(1, darken(side.color, 0.3));
    c2d.fillStyle = g;
    c2d.fillRect(side.rect.x, side.rect.y, side.rect.w, side.rect.h);
  }
}

const FILLS = new Set<ExtendFill>(['blur', 'mirror', 'edge', 'solid']);
const POSITIONS = new Set<ExtendPosition>(['start', 'center', 'end']);

export function renderExtend(source: HTMLCanvasElement, options: ToolOptions, preview: boolean): HTMLCanvasElement {
  const fill = FILLS.has(options.fill as ExtendFill) ? (options.fill as ExtendFill) : 'blur';
  const position = POSITIONS.has(options.position as ExtendPosition) ? (options.position as ExtendPosition) : 'center';
  const solid =
    fill === 'solid' ? (chosenColor(String(options.color ?? 'white'), String(options.customColor ?? ''), 'Fill colour') ?? '#ffffff') : null;
  let { width, height } = extendSize(options);
  if (preview) {
    const k = Math.min(1, PREVIEW_SIDE / Math.max(width, height));
    width = Math.max(1, Math.round(width * k));
    height = Math.max(1, Math.round(height * k));
  }
  const box = placePhoto(source.width, source.height, width, height, position);
  const photo = resizeCanvas(source, box.w, box.h);
  const out = makeCanvas(width, height);
  const c2d = context2d(out);
  if (fill === 'blur') drawBlurred(c2d, source, width, height);
  else if (fill === 'mirror') drawMirrored(c2d, photo, box, width, height);
  else if (fill === 'edge') drawEdgeColors(c2d, photo, box, width, height);
  else if (solid) {
    c2d.fillStyle = solid;
    c2d.fillRect(0, 0, width, height);
  }
  c2d.drawImage(photo, box.x, box.y);
  return out;
}

export const extendEngine = canvasToolEngine('image-extend', renderExtend, 'extended');
