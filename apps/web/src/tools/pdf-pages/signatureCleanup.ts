/**
 * Turn a photo or scan of a handwritten signature into transparent ink:
 * estimate the paper colour locally (so shadows and uneven light don't leave
 * grey patches), make the paper transparent with soft edges, drop specks, and
 * crop to the signature. Plain RGBA in and out, so it runs anywhere.
 */

export interface Rgba {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface CleanupOptions {
  /** 0–100. Higher removes more faint marks and shadows (and thin strokes). */
  cleanup: number;
  /** Recolour the ink, e.g. "#1d4ed8"; null keeps the original colour. */
  ink: string | null;
}

export interface CleanupResult {
  image: Rgba;
  /** The image already had a transparent background, so only crop/recolour ran. */
  keptTransparency: boolean;
}

/** How much of the image must be see-through to count as an existing cut-out. */
const TRANSPARENT_SHARE = 0.01;
const PADDING = 8;

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function parseHex(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hasTransparency({ data, width, height }: Rgba): boolean {
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 255) < 250) clear++;
  return clear > width * height * TRANSPARENT_SHARE;
}

/**
 * Paper brightness around each pixel: the 90th-percentile luminance of a grid of
 * tiles (ink is the minority in each tile), bilinearly interpolated between tiles.
 */
function paperMap(lum: Float32Array, width: number, height: number): Float32Array {
  const tile = Math.max(16, Math.round(Math.max(width, height) / 12));
  const cols = Math.ceil(width / tile);
  const rows = Math.ceil(height / tile);
  const levels = new Float32Array(cols * rows);
  const hist = new Uint32Array(256);
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      hist.fill(0);
      const x0 = tx * tile;
      const y0 = ty * tile;
      const x1 = Math.min(width, x0 + tile);
      const y1 = Math.min(height, y0 + tile);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const v = Math.round(lum[y * width + x] ?? 0);
          hist[v] = (hist[v] ?? 0) + 1;
        }
      }
      const target = (x1 - x0) * (y1 - y0) * 0.9;
      let seen = 0;
      let level = 255;
      for (let v = 0; v < 256; v++) {
        seen += hist[v] ?? 0;
        if (seen >= target) {
          level = v;
          break;
        }
      }
      levels[ty * cols + tx] = level;
    }
  }
  // A tile that is all ink would report ink as "paper"; never go far below the page's paper.
  const sorted = Float32Array.from(levels).sort();
  const pagePaper = sorted[Math.floor(sorted.length * 0.75)] ?? 255;
  for (let i = 0; i < levels.length; i++) levels[i] = Math.max(levels[i] ?? 0, pagePaper * 0.55);

  const out = new Float32Array(width * height);
  const at = (tx: number, ty: number): number =>
    levels[Math.min(rows - 1, Math.max(0, ty)) * cols + Math.min(cols - 1, Math.max(0, tx))] ?? 255;
  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) / tile - 0.5;
    const ty = Math.floor(fy);
    const wy = fy - ty;
    for (let x = 0; x < width; x++) {
      const fx = (x + 0.5) / tile - 0.5;
      const tx = Math.floor(fx);
      const wx = fx - tx;
      const top = at(tx, ty) * (1 - wx) + at(tx + 1, ty) * wx;
      const bottom = at(tx, ty + 1) * (1 - wx) + at(tx + 1, ty + 1) * wx;
      out[y * width + x] = top * (1 - wy) + bottom * wy;
    }
  }
  return out;
}

/** Clear connected ink blobs smaller than `minArea` pixels (dust, paper grain). */
function removeSpecks(alpha: Uint8ClampedArray, width: number, height: number, minArea: number): void {
  const seen = new Uint8Array(width * height);
  const stack: number[] = [];
  const blob: number[] = [];
  for (let start = 0; start < alpha.length; start++) {
    if (seen[start] || (alpha[start] ?? 0) === 0) continue;
    blob.length = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length > 0) {
      const p = stack.pop() as number;
      blob.push(p);
      const x = p % width;
      const neighbours = [
        x > 0 ? p - 1 : -1,
        x < width - 1 ? p + 1 : -1,
        p >= width ? p - width : -1,
        p < width * (height - 1) ? p + width : -1,
      ];
      for (const q of neighbours) {
        if (q >= 0 && !seen[q] && (alpha[q] ?? 0) > 0) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    if (blob.length < minArea) for (const p of blob) alpha[p] = 0;
  }
}

/** Crop to visible pixels plus padding; null when nothing is visible. */
function crop(image: Rgba): Rgba | null {
  const { data, width, height } = image;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) > 8) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < 0) return null;
  left = Math.max(0, left - PADDING);
  top = Math.max(0, top - PADDING);
  right = Math.min(width - 1, right + PADDING);
  bottom = Math.min(height - 1, bottom + PADDING);
  const w = right - left + 1;
  const h = bottom - top + 1;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((top + y) * width + left) * 4;
    out.set(data.subarray(from, from + w * 4), y * w * 4);
  }
  return { data: out, width: w, height: h };
}

export function cleanupSignature(input: Rgba, options: CleanupOptions): CleanupResult | null {
  const { width, height } = input;
  const data = new Uint8ClampedArray(input.data);
  const ink = options.ink ? parseHex(options.ink) : null;
  const keptTransparency = hasTransparency(input);

  if (!keptTransparency) {
    const lum = new Float32Array(width * height);
    for (let i = 0; i < lum.length; i++) {
      lum[i] = luminance(data[i * 4] ?? 0, data[i * 4 + 1] ?? 0, data[i * 4 + 2] ?? 0);
    }
    const paper = paperMap(lum, width, height);
    // How much darker than the local paper, as a share (so it ignores shadows).
    const cleanup = Math.min(100, Math.max(0, options.cleanup)) / 100;
    const low = 0.06 + cleanup * 0.3;
    const high = low + 0.14;
    const alpha = new Uint8ClampedArray(width * height);
    for (let i = 0; i < alpha.length; i++) {
      const p = paper[i] ?? 255;
      const dark = p > 0 ? (p - (lum[i] ?? 0)) / p : 0;
      const t = Math.min(1, Math.max(0, (dark - low) / (high - low)));
      alpha[i] = Math.round(t * t * (3 - 2 * t) * 255);
    }
    removeSpecks(alpha, width, height, Math.max(6, Math.round(width * height * 0.00004)));
    for (let i = 0; i < alpha.length; i++) data[i * 4 + 3] = alpha[i] ?? 0;
  }

  if (ink) {
    for (let i = 0; i < width * height; i++) {
      data[i * 4] = ink[0];
      data[i * 4 + 1] = ink[1];
      data[i * 4 + 2] = ink[2];
    }
  }

  const image = crop({ data, width, height });
  return image ? { image, keptTransparency } : null;
}
