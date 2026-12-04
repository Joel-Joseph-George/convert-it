import { EngineError, type BrowserEngine, type ConvertResult } from '../types';
import { baseNameOf, checkCancelled, context2d, decodeToCanvas, encodeCanvas, makeCanvas, resizeCanvas } from './canvas';

/**
 * Signature extractor: a photo of a signature on paper becomes a transparent
 * PNG of just the ink, cropped with a small margin. The cleanup itself is the
 * one Sign PDF uses (tools/pdf-pages/signatureCleanup.ts).
 */

/** Photos are worked on at most this long on their longest side; plenty for a signature. */
const MAX_SIDE = 2400;

export const INK_COLORS: Record<string, string | null> = {
  original: null,
  black: '#111111',
  blue: '#1d4ed8',
};

export const signatureEngine: BrowserEngine = {
  id: 'image-signature',
  async run(files, options, _format, ctx) {
    const { cleanupSignature } = await import('@/tools/pdf-pages/signatureCleanup');
    const cleanup = Math.min(100, Math.max(0, Number(options.strength ?? 50)));
    const ink = INK_COLORS[String(options.ink ?? 'original')] ?? null;
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx);
      let canvas = await decodeToCanvas(file);
      const scale = Math.min(1, MAX_SIDE / Math.max(canvas.width, canvas.height));
      if (scale < 1) canvas = resizeCanvas(canvas, Math.round(canvas.width * scale), Math.round(canvas.height * scale));
      const { width, height } = canvas;
      const pixels = context2d(canvas, true).getImageData(0, 0, width, height);
      const result = cleanupSignature({ data: pixels.data, width, height }, { cleanup, ink });
      if (!result) {
        throw new EngineError(
          'CONVERSION_FAILED',
          `No signature found in ${file.name}. Lower the strength, or use a closer photo with dark ink.`,
        );
      }
      const out = makeCanvas(result.image.width, result.image.height);
      const outCtx = context2d(out);
      const data = outCtx.createImageData(result.image.width, result.image.height);
      data.data.set(result.image.data);
      outCtx.putImageData(data, 0, 0);
      const blob = await encodeCanvas(out, 'png');
      results.push({
        filename: `${baseNameOf(file.name)}_signature.png`,
        blob,
        mime: 'image/png',
        sizeBytes: blob.size,
      });
      ctx.onProgress(Math.round(((i + 1) / files.length) * 100));
    }
    return results;
  },
};
