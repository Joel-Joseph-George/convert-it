import { EngineError, type BrowserEngine } from '../types';
import { baseNameOf, checkCancelled, chosenColor, context2d, decodeToCanvas, makeCanvas, resizeCanvas } from './canvas';
import { containRect } from './social';

/** Several images into an animated GIF, with gifenc (the encoder Video to GIF uses). */

export const MAX_GIF_FRAMES = 100;

/** The GIF's size: the first image's shape, no wider than `maxWidth` and never upscaled. */
export function gifFrameSize(width: number, height: number, maxWidth: number): { width: number; height: number } {
  if (!(width > 0 && height > 0)) throw new EngineError('FILE_CORRUPT', 'The first image is empty.');
  const w = Math.max(1, Math.min(width, Math.round(maxWidth)));
  return { width: w, height: Math.max(1, Math.round((height * w) / width)) };
}

/** gifenc's repeat: 0 loops forever, -1 plays once. */
export function gifRepeat(loop: boolean): number {
  return loop ? 0 : -1;
}

/** Frame delay in milliseconds, kept to what browsers play (20 ms – 10 s). */
export function gifDelay(value: unknown): number {
  const ms = Math.round(Number(value));
  if (!Number.isFinite(ms)) return 500;
  return Math.min(10_000, Math.max(20, ms));
}

export const gifMakerEngine: BrowserEngine = {
  id: 'image-gif-maker',
  async run(files, options, _targetFormat, ctx) {
    if (files.length < 2) throw new EngineError('INVALID_OPTIONS', 'Add two or more images to make an animation.');
    if (files.length > MAX_GIF_FRAMES) throw new EngineError('TOO_MANY_FILES', `A GIF can have up to ${MAX_GIF_FRAMES} frames here.`);
    const { GIFEncoder, applyPalette, quantize } = await import('gifenc');
    const delay = gifDelay(options.delay ?? 500);
    const repeat = gifRepeat(options.loop !== false);
    const background = chosenColor(String(options.background ?? 'white'), String(options.customBackground ?? '')) ?? '#ffffff';
    const gif = GIFEncoder();
    let size: { width: number; height: number } | null = null;
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx);
      const source = await decodeToCanvas(file);
      size ??= gifFrameSize(source.width, source.height, Number(options.maxWidth ?? 480));
      // Every frame is fitted into the first one's size, centred on the background.
      const frame = makeCanvas(size.width, size.height);
      const c2d = context2d(frame, true);
      c2d.fillStyle = background;
      c2d.fillRect(0, 0, size.width, size.height);
      const box = containRect(source.width, source.height, size.width, size.height);
      const w = Math.max(1, Math.round(box.w));
      const h = Math.max(1, Math.round(box.h));
      c2d.drawImage(resizeCanvas(source, w, h), Math.round(box.x), Math.round(box.y));
      const { data } = c2d.getImageData(0, 0, size.width, size.height);
      const palette = quantize(data, 256);
      gif.writeFrame(applyPalette(data, palette), size.width, size.height, {
        palette,
        delay,
        ...(i === 0 ? { repeat } : {}),
      });
      ctx.onProgress(Math.round(((i + 1) / files.length) * 95));
    }
    gif.finish();
    const blob = new Blob([gif.bytes()], { type: 'image/gif' });
    ctx.onProgress(100);
    return [{ filename: `${baseNameOf(files[0]?.name ?? 'animation')}_animation.gif`, blob, mime: 'image/gif', sizeBytes: blob.size }];
  },
};
