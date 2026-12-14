import { EngineError, type BrowserEngine, type ConvertResult } from '../types';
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
import type { Rect } from './stitch';
import { SOCIAL_PRESETS } from '@/features/registry/groups/image';

/** Resize a picture for a social network: crop to fill the frame, or fit it inside on a background. */

export { SOCIAL_PRESETS };

export type CropFocus = 'center' | 'top' | 'bottom' | 'left' | 'right';

/** The source rectangle to crop so it fills `dstW` × `dstH` exactly (like CSS object-fit: cover). */
export function coverRect(srcW: number, srcH: number, dstW: number, dstH: number, focus: CropFocus = 'center'): Rect {
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const w = Math.min(srcW, dstW / scale);
  const h = Math.min(srcH, dstH / scale);
  let x = (srcW - w) / 2;
  let y = (srcH - h) / 2;
  if (focus === 'top') y = 0;
  if (focus === 'bottom') y = srcH - h;
  if (focus === 'left') x = 0;
  if (focus === 'right') x = srcW - w;
  return { x, y, w, h };
}

/** Where the whole picture goes inside `dstW` × `dstH`, centred (like object-fit: contain). */
export function containRect(srcW: number, srcH: number, dstW: number, dstH: number): Rect {
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  return { x: (dstW - w) / 2, y: (dstH - h) / 2, w, h };
}

const FOCUSES = new Set<CropFocus>(['center', 'top', 'bottom', 'left', 'right']);

export const socialEngine: BrowserEngine = {
  id: 'image-social',
  async run(files, options, targetFormat, ctx) {
    const preset = SOCIAL_PRESETS.find((p) => p.id === options.preset);
    if (!preset) throw new EngineError('INVALID_OPTIONS', 'Pick a platform size.');
    const fit = options.fit === 'fit';
    const focus = FOCUSES.has(options.focus as CropFocus) ? (options.focus as CropFocus) : 'center';
    const background = fit ? chosenColor(String(options.background ?? 'white'), String(options.customBackground ?? '')) : null;
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx);
      const source = await decodeToCanvas(file);
      const out = makeCanvas(preset.width, preset.height);
      const c2d = context2d(out);
      if (fit) {
        if (background) {
          c2d.fillStyle = background;
          c2d.fillRect(0, 0, out.width, out.height);
        }
        const box = containRect(source.width, source.height, preset.width, preset.height);
        const w = Math.max(1, Math.round(box.w));
        const h = Math.max(1, Math.round(box.h));
        c2d.drawImage(resizeCanvas(source, w, h), Math.round(box.x), Math.round(box.y));
      } else {
        const crop = coverRect(source.width, source.height, preset.width, preset.height, focus);
        const cropped = makeCanvas(crop.w, crop.h);
        context2d(cropped).drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, cropped.width, cropped.height);
        c2d.drawImage(resizeCanvas(cropped, preset.width, preset.height), 0, 0);
      }
      const format = outputFormatFor(file.name, targetFormat);
      results.push(await canvasResult(out, format, `${baseNameOf(file.name)}_${preset.id}.${format}`));
      ctx.onProgress(Math.round(((i + 1) / files.length) * 100));
    }
    return results;
  },
};
