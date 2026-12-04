import { blockSize, pixelRect, scaleRect, type RedactArea } from './geometry';

/**
 * Paint the redactions onto a canvas that already shows the image. `scale` is
 * canvas pixels per source pixel (1 for the export, smaller for the preview).
 * Blur and pixelate only read pixels inside each area, so nothing from outside
 * leaks in, and both throw detail away, so they can't be undone.
 */
export function applyRedactions(
  canvas: HTMLCanvasElement,
  areas: readonly RedactArea[],
  scale: number,
  sourceW: number,
  sourceH: number,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  for (const area of areas) {
    const r = pixelRect(scaleRect(area, scale), canvas.width, canvas.height);
    if (r.w < 1 || r.h < 1) continue;
    if (area.effect === 'black') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      continue;
    }
    const block = Math.max(1, blockSize(sourceW, sourceH, area) * scale);
    const sw = Math.max(1, Math.ceil(r.w / block));
    const sh = Math.max(1, Math.ceil(r.h / block));
    const small = document.createElement('canvas');
    small.width = sw;
    small.height = sh;
    const sctx = small.getContext('2d');
    if (!sctx) continue;
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(canvas, r.x, r.y, r.w, r.h, 0, 0, sw, sh);
    ctx.save();
    if (area.effect === 'pixelate') {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, sw, sh, r.x, r.y, r.w, r.h);
    } else {
      // Blur: scale the tiny copy up in two smooth steps, which softens the block edges.
      const mid = document.createElement('canvas');
      mid.width = Math.max(1, Math.min(r.w, sw * 4));
      mid.height = Math.max(1, Math.min(r.h, sh * 4));
      const mctx = mid.getContext('2d');
      if (mctx) {
        mctx.imageSmoothingEnabled = true;
        mctx.imageSmoothingQuality = 'high';
        mctx.drawImage(small, 0, 0, mid.width, mid.height);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(mctx ? mid : small, r.x, r.y, r.w, r.h);
    }
    ctx.restore();
  }
}
