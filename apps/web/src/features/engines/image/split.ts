import { EngineError, type BrowserEngine, type ConvertResult } from '../types';
import {
  baseNameOf,
  checkCancelled,
  context2d,
  decodeToCanvas,
  encodeCanvas,
  makeCanvas,
  type RasterFormat,
} from './canvas';
import type { Rect } from './stitch';

/** Split an image into a grid (e.g. 3 × 3 for Instagram) or N carousel slides; the tiles come as a ZIP. */

export const MAX_SPLIT = 20;

/** Cut `size` pixels into `parts` whole-pixel pieces; the spare pixels go to the first pieces. */
export function splitLengths(size: number, parts: number): number[] {
  const base = Math.floor(size / parts);
  const extra = size - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < extra ? 1 : 0));
}

/** The tiles in reading order (left to right, top to bottom). */
export function splitRects(width: number, height: number, rows: number, columns: number): Rect[] {
  if (!Number.isInteger(rows) || !Number.isInteger(columns) || rows < 1 || columns < 1) {
    throw new EngineError('INVALID_OPTIONS', 'Rows and columns must be whole numbers of 1 or more.');
  }
  if (rows > MAX_SPLIT || columns > MAX_SPLIT) {
    throw new EngineError('INVALID_OPTIONS', `Use at most ${MAX_SPLIT} rows and ${MAX_SPLIT} columns.`);
  }
  if (rows > height || columns > width) {
    throw new EngineError('INVALID_OPTIONS', `A ${width} × ${height} image can't be cut into ${columns} × ${rows} tiles.`);
  }
  const ws = splitLengths(width, columns);
  const hs = splitLengths(height, rows);
  const rects: Rect[] = [];
  let y = 0;
  for (const h of hs) {
    let x = 0;
    for (const w of ws) {
      rects.push({ x, y, w, h });
      x += w;
    }
    y += h;
  }
  return rects;
}

/** Rows and columns for the chosen mode: a grid, or N slides side by side (a carousel). */
export function splitGrid(options: Record<string, string | number | boolean>): { rows: number; columns: number } {
  if (options.mode === 'carousel') return { rows: 1, columns: Math.round(Number(options.slides ?? 3)) };
  return { rows: Math.round(Number(options.rows ?? 3)), columns: Math.round(Number(options.columns ?? 3)) };
}

const TILE_FORMATS = new Set<RasterFormat>(['png', 'jpg', 'webp']);

export const splitEngine: BrowserEngine = {
  id: 'image-split',
  async run(files, options, _targetFormat, ctx) {
    const { rows, columns } = splitGrid(options);
    const format: RasterFormat = TILE_FORMATS.has(options.tileFormat as RasterFormat) ? (options.tileFormat as RasterFormat) : 'png';
    const { createZipArchive } = await import('../zipUtil');
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx);
      const source = await decodeToCanvas(file);
      const rects = splitRects(source.width, source.height, rows, columns);
      const stem = baseNameOf(file.name);
      const digits = String(rects.length).length;
      const entries: { name: string; data: Uint8Array }[] = [];
      for (const [n, rect] of rects.entries()) {
        checkCancelled(ctx);
        const tile = makeCanvas(rect.w, rect.h);
        context2d(tile).drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
        const blob = await encodeCanvas(tile, format);
        entries.push({ name: `${stem}_${String(n + 1).padStart(digits, '0')}.${format}`, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      const zip = await createZipArchive(entries);
      results.push({ filename: `${stem}_tiles.zip`, blob: zip, mime: 'application/zip', sizeBytes: zip.size });
      ctx.onProgress(Math.round(((i + 1) / files.length) * 100));
    }
    return results;
  },
};
