import type { BrowserEngine, ConvertResult } from '../types';
import { baseNameOf, canvasResult, checkCancelled, decodeToCanvas, outputFormatFor } from './canvas';

/**
 * The shape of the photo tools with a live preview (filters, captions,
 * screenshot beautifier, image extender): one function draws the result from
 * an upright source canvas. The engine runs it on each full-size photo; the
 * preview runs the same function on a small copy of the first one.
 */

export type ToolOptions = Record<string, string | number | boolean>;

/**
 * Draw the result. `preview` is true for the live preview: the source is a
 * small copy, so tools with a fixed output size draw it smaller too.
 */
export type CanvasRender = (source: HTMLCanvasElement, options: ToolOptions, preview: boolean) => HTMLCanvasElement | Promise<HTMLCanvasElement>;

/** Longest side of the copy the live preview draws from. */
export const PREVIEW_SIDE = 960;

export function canvasToolEngine(id: string, render: CanvasRender, suffix: string): BrowserEngine {
  return {
    id,
    async run(files, options, targetFormat, ctx) {
      const results: ConvertResult[] = [];
      for (const [i, file] of files.entries()) {
        checkCancelled(ctx);
        const source = await decodeToCanvas(file);
        const out = await render(source, options, false);
        const format = outputFormatFor(file.name, targetFormat);
        results.push(await canvasResult(out, format, `${baseNameOf(file.name)}_${suffix}.${format}`));
        ctx.onProgress(Math.round(((i + 1) / files.length) * 100));
      }
      return results;
    },
  };
}
