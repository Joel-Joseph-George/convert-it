/**
 * Image compare: where two pictures of the same size differ. Pixels that
 * differ by more than the threshold are painted in a highlight colour over a
 * faded copy of the first picture.
 */

export interface DiffResult {
  /** RGBA of the difference picture. */
  data: Uint8ClampedArray<ArrayBuffer>;
  /** Pixels that differ by more than the threshold. */
  changed: number;
  total: number;
}

/** Largest per-channel difference of a pixel, 0–255 (alpha counts too). */
export function pixelDifference(a: ArrayLike<number>, b: ArrayLike<number>, i: number): number {
  return Math.max(
    Math.abs((a[i] ?? 0) - (b[i] ?? 0)),
    Math.abs((a[i + 1] ?? 0) - (b[i + 1] ?? 0)),
    Math.abs((a[i + 2] ?? 0) - (b[i + 2] ?? 0)),
    Math.abs((a[i + 3] ?? 0) - (b[i + 3] ?? 0)),
  );
}

/**
 * Compare two RGBA buffers of the same size. `threshold` (0–255) ignores small
 * differences such as JPEG noise.
 */
export function diffImages(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  threshold = 16,
  highlight: [number, number, number] = [255, 0, 85],
): DiffResult {
  if (a.length !== b.length) throw new Error('The two pictures must be the same size to compare.');
  const data = new Uint8ClampedArray(a.length);
  let changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (pixelDifference(a, b, i) > threshold) {
      changed++;
      data[i] = highlight[0];
      data[i + 1] = highlight[1];
      data[i + 2] = highlight[2];
      data[i + 3] = 255;
    } else {
      // A faded, grey copy of the first picture, so the highlights stand out.
      const grey = 0.299 * (a[i] ?? 0) + 0.587 * (a[i + 1] ?? 0) + 0.114 * (a[i + 2] ?? 0);
      const v = Math.round(255 - (255 - grey) * 0.25);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, changed, total: a.length / 4 };
}

/** "0.42% of pixels differ" style summary. */
export function describeDiff(changed: number, total: number): string {
  if (total === 0) return 'Nothing to compare.';
  if (changed === 0) return 'The images are identical (within the threshold).';
  const pct = (changed / total) * 100;
  const shown = pct < 0.01 ? '<0.01' : pct < 10 ? pct.toFixed(2) : pct.toFixed(1);
  return `${changed.toLocaleString('en')} of ${total.toLocaleString('en')} pixels differ (${shown}%).`;
}
