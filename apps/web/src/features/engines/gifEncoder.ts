import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import type { ConvertContext } from './types';
import { EngineError } from './types';

/** The size of the GIF: never wider than the source or `maxWidth`, height even and in proportion. */
export function gifSize(sourceWidth: number, sourceHeight: number, maxWidth: number): { width: number; height: number } {
  const width = Math.max(2, Math.min(sourceWidth, maxWidth));
  const height = Math.max(2, Math.round((sourceHeight * width) / sourceWidth / 2) * 2);
  return { width, height };
}

/** Frame times, `fps` per second across the clip. */
export function frameTimes(start: number, duration: number, fps: number): number[] {
  const count = Math.max(1, Math.floor(duration * fps + 1e-6));
  return Array.from({ length: count }, (_, i) => start + i / fps);
}

/**
 * Video to GIF: Mediabunny decodes frames at the chosen rate and size with
 * WebCodecs, gifenc picks a 256-colour palette for each second and writes the GIF.
 * Returns null when the browser can't decode the video, for ffmpeg.wasm to try.
 */
/**
 * The part of a clip to turn into a GIF: from `from` seconds, for `length`
 * seconds (0 or less for the rest). Refuses a start past the end.
 */
export function gifWindow(first: number, total: number, from: number, length: number, name: string): { start: number; duration: number } {
  const skip = Math.max(0, from || 0);
  if (skip >= total) {
    throw new EngineError('INVALID_OPTIONS', `"${name}" is only ${Math.floor(total * 10) / 10} seconds long, so it can't start at ${skip} seconds.`);
  }
  const rest = total - skip;
  return { start: first + skip, duration: length > 0 ? Math.min(length, rest) : rest };
}

export async function videoToGif(
  file: File,
  fps: number,
  maxWidth: number,
  ctx: ConvertContext,
  from = 0,
  length = 0,
): Promise<Blob | null> {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    if (!(await input.canRead())) return null;
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no video to turn into a GIF.`);
    if (!(await track.canDecode())) return null;

    const { width, height } = gifSize(await track.getDisplayWidth(), await track.getDisplayHeight(), maxWidth);
    const first = await input.getFirstTimestamp([track]);
    const { start, duration } = gifWindow(first, (await input.computeDuration([track])) - first, from, length, file.name);
    const times = frameTimes(start, duration, fps);
    const sink = new mb.CanvasSink(track, { width, height, fit: 'fill', poolSize: 2 });
    const gif = GIFEncoder();
    const delay = Math.round(1000 / fps);

    // Choosing a palette is the slow part; one per second of video keeps colours right as scenes change.
    let palette: ReturnType<typeof quantize> | null = null;
    let done = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Operation was cancelled.');
      done++;
      if (!frame) continue;
      const context = frame.canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      if (!context) continue;
      const { data } = context.getImageData(0, 0, width, height);
      if (!palette || done % Math.max(1, Math.round(fps)) === 1) palette = quantize(data, 256);
      gif.writeFrame(applyPalette(data, palette), width, height, { palette, delay });
      ctx.onProgress(Math.min(99, Math.round((done / times.length) * 100)));
    }
    gif.finish();
    return new Blob([gif.bytes()], { type: 'image/gif' });
  } finally {
    input.dispose();
  }
}
