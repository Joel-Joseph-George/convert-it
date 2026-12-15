import { loadMediabunny } from '../mediaEngine';
import { ConvertContext, ConvertResult, EngineError } from '../types';
import { cancelled, openInput } from './common';
import { baseName } from './mediaMath';
import { formatTime } from './mediaMath';

/**
 * Frame Extractor: single frames, a frame every N seconds (ZIP), or a contact
 * sheet (one image with a grid of frames and their times). Frames are read
 * with Mediabunny's CanvasSink; containers it can't open fall back to seeking
 * a <video> element.
 */

export type FrameFormat = 'png' | 'jpg';
export const FRAME_MIME: Record<FrameFormat, string> = { png: 'image/png', jpg: 'image/jpeg' };
/** Most frames one ZIP may hold. */
export const MAX_FRAMES = 600;

/** Times for "every N seconds", starting at 0, at most MAX_FRAMES. */
export function intervalTimes(duration: number, every: number): number[] {
  if (!(duration > 0) || !(every > 0)) return [];
  const times: number[] = [];
  for (let t = 0; t < duration - 1e-3 && times.length < MAX_FRAMES; t += every) times.push(Number(t.toFixed(3)));
  return times;
}

/** `count` times spread evenly, each in the middle of its slice (no black first frame). */
export function evenTimes(duration: number, count: number): number[] {
  if (!(duration > 0) || count < 1) return [];
  return Array.from({ length: count }, (_, i) => Number((((i + 0.5) * duration) / count).toFixed(3)));
}

export interface SheetLayout {
  width: number;
  height: number;
  cellW: number;
  cellH: number;
  gap: number;
  label: number;
  /** Top-left of each cell's picture. */
  cells: { x: number; y: number }[];
}

/** Grid geometry for a contact sheet of `cols` × `rows` frames, each `cellW` wide. */
export function sheetLayout(videoW: number, videoH: number, cols: number, rows: number, cellW = 320): SheetLayout {
  const cellH = Math.max(1, Math.round((cellW * videoH) / Math.max(1, videoW)));
  const gap = 8;
  const label = 20;
  const cells: { x: number; y: number }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) cells.push({ x: gap + c * (cellW + gap), y: gap + r * (cellH + label + gap) });
  }
  return {
    width: gap + cols * (cellW + gap),
    height: gap + rows * (cellH + label + gap),
    cellW,
    cellH,
    gap,
    label,
    cells,
  };
}

/** File name for a frame at `time`: "clip-0m05.250s.png". */
export function frameName(source: string, time: number, format: FrameFormat): string {
  const m = Math.floor(time / 60);
  const s = (time - m * 60).toFixed(3).padStart(6, '0');
  return `${baseName(source)}-${m}m${s}s.${format}`;
}

type Drawable = HTMLCanvasElement | OffscreenCanvas | HTMLVideoElement;

/** Yields a drawable picture for each time, in order. */
async function* framesAt(
  file: File,
  times: number[],
  width: number | undefined,
  ctx: ConvertContext,
): AsyncGenerator<{ time: number; image: Drawable; w: number; h: number }> {
  const mb = await loadMediabunny();
  const input = openInput(mb, file);
  let yielded = 0;
  try {
    if (await input.canRead()) {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new EngineError('CONVERSION_FAILED', `"${file.name}" has no video track.`);
      if (!(await track.canDecode())) throw new Error('undecodable');
      const sink = new mb.CanvasSink(track, { ...(width ? { width } : {}), poolSize: 2 });
      let i = 0;
      for await (const wrapped of sink.canvasesAtTimestamps(times)) {
        if (ctx.signal?.aborted) throw cancelled();
        const time = times[i++] ?? 0;
        if (wrapped) {
          yielded++;
          yield { time, image: wrapped.canvas, w: wrapped.canvas.width, h: wrapped.canvas.height };
        }
      }
      return;
    }
  } catch (err) {
    // Fall back only before the first frame: starting over would repeat frames.
    if (err instanceof EngineError || yielded > 0) throw err;
  } finally {
    input.dispose();
  }
  yield* framesFromElement(file, times, ctx);
}

/** Fallback: seek a hidden <video> to each time. */
async function* framesFromElement(
  file: File,
  times: number[],
  ctx: ConvertContext,
): AsyncGenerator<{ time: number; image: Drawable; w: number; h: number }> {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  const url = URL.createObjectURL(file);
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () =>
        reject(
          new EngineError('CONVERSION_FAILED', `This browser cannot play "${file.name}". Convert it to MP4 first.`),
        );
    });
    for (const time of times) {
      if (ctx.signal?.aborted) throw cancelled();
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
        video.currentTime = Math.min(time, Math.max(0, video.duration - 0.01));
      });
      yield { time, image: video, w: video.videoWidth, h: video.videoHeight };
    }
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
    video.load();
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, format: FrameFormat, quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new EngineError('CONVERSION_FAILED', 'Could not encode the image.'))),
      FRAME_MIME[format],
      quality,
    ),
  );
}

function snapshot(image: Drawable, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')?.drawImage(image as CanvasImageSource, 0, 0, w, h);
  return canvas;
}

/** One image per time: a single file for one time, a ZIP for several. */
export async function extractFrames(
  file: File,
  times: number[],
  format: FrameFormat,
  ctx: ConvertContext,
): Promise<ConvertResult> {
  if (!times.length) throw new EngineError('INVALID_OPTIONS', 'Choose at least one frame.');
  if (times.length > MAX_FRAMES)
    throw new EngineError('INVALID_OPTIONS', `That would be more than ${MAX_FRAMES} frames. Choose a longer interval.`);
  const entries: { name: string; data: Uint8Array }[] = [];
  let done = 0;
  for await (const frame of framesAt(file, times, undefined, ctx)) {
    const blob = await canvasToBlob(snapshot(frame.image, frame.w, frame.h), format);
    entries.push({ name: frameName(file.name, frame.time, format), data: new Uint8Array(await blob.arrayBuffer()) });
    ctx.onProgress(Math.round((++done / times.length) * 95));
  }
  if (!entries.length) throw new EngineError('CONVERSION_FAILED', 'No frames could be read at those times.');
  const [only] = entries;
  if (only && entries.length === 1) {
    const blob = new Blob([only.data as BlobPart], { type: FRAME_MIME[format] });
    ctx.onProgress(100);
    return { filename: only.name, blob, mime: blob.type, sizeBytes: blob.size };
  }
  const { zipSync } = await import('fflate');
  // Images are already compressed: store them.
  const zip = zipSync(Object.fromEntries(entries.map((e) => [e.name, [e.data, { level: 0 }]])));
  const blob = new Blob([zip as BlobPart], { type: 'application/zip' });
  ctx.onProgress(100);
  return { filename: `${baseName(file.name)}-frames.zip`, blob, mime: blob.type, sizeBytes: blob.size };
}

/** A grid of `cols` × `rows` evenly spaced frames with their times, as one image. */
export async function contactSheet(
  file: File,
  opts: {
    cols: number;
    rows: number;
    duration: number;
    videoW: number;
    videoH: number;
    format: FrameFormat;
    dark?: boolean;
  },
  ctx: ConvertContext,
): Promise<ConvertResult> {
  const { cols, rows } = opts;
  if (cols < 1 || rows < 1 || cols * rows > 100)
    throw new EngineError('INVALID_OPTIONS', 'Choose between 1 and 100 frames.');
  const layout = sheetLayout(opts.videoW, opts.videoH, cols, rows);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const g = canvas.getContext('2d');
  if (!g) throw new EngineError('CONVERSION_FAILED', 'This browser could not draw the contact sheet.');
  g.fillStyle = opts.dark ? '#111111' : '#ffffff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
  g.textBaseline = 'middle';
  const times = evenTimes(opts.duration, cols * rows);
  let i = 0;
  for await (const frame of framesAt(file, times, layout.cellW, ctx)) {
    const cell = layout.cells[i++];
    if (!cell) break;
    // Letterbox frames whose shape differs from the first (rotation, odd sizes).
    const scale = Math.min(layout.cellW / frame.w, layout.cellH / frame.h);
    const w = frame.w * scale;
    const h = frame.h * scale;
    g.drawImage(
      frame.image as CanvasImageSource,
      cell.x + (layout.cellW - w) / 2,
      cell.y + (layout.cellH - h) / 2,
      w,
      h,
    );
    g.fillStyle = opts.dark ? '#d4d4d4' : '#404040';
    g.fillText(formatTime(frame.time, 1), cell.x, cell.y + layout.cellH + layout.label / 2);
    ctx.onProgress(Math.round((i / times.length) * 95));
  }
  const blob = await canvasToBlob(canvas, opts.format);
  ctx.onProgress(100);
  return {
    filename: `${baseName(file.name)}-contact-sheet.${opts.format}`,
    blob,
    mime: blob.type,
    sizeBytes: blob.size,
  };
}
