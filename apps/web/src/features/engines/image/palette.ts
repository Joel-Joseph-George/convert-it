/**
 * The main colours of a picture, by median cut: the pixels are split again
 * and again along their widest colour channel until there are as many boxes
 * as colours wanted; each box gives one colour, its most common shade.
 */

export interface PaletteColor {
  r: number;
  g: number;
  b: number;
  hex: string;
  /** Share of the (opaque) pixels this colour stands for, 0–1. */
  share: number;
}

/** Most pixels looked at; bigger pictures are sampled evenly. */
export const PALETTE_SAMPLE = 65_536;

export function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

/** Opaque pixels as packed 0xRRGGBB, at most `max` of them, taken evenly across the picture. */
export function samplePixels(data: Uint8ClampedArray | Uint8Array, max = PALETTE_SAMPLE): Uint32Array {
  const total = Math.floor(data.length / 4);
  const step = Math.max(1, Math.ceil(total / max));
  const out = new Uint32Array(Math.ceil(total / step));
  let n = 0;
  for (let p = 0; p < total; p += step) {
    const i = p * 4;
    if ((data[i + 3] ?? 0) < 128) continue;
    out[n++] = ((data[i] ?? 0) << 16) | ((data[i + 1] ?? 0) << 8) | (data[i + 2] ?? 0);
  }
  return out.subarray(0, n);
}

const channel = (c: number, shift: number): number => (c >> shift) & 255;

/** `count` colours (2–16), most common first. Fewer when the picture has fewer distinct colours. */
export function medianCut(pixels: Uint32Array, count: number): PaletteColor[] {
  const wanted = Math.min(16, Math.max(1, Math.round(count) || 1));
  if (pixels.length === 0) return [];
  let boxes: Uint32Array[] = [pixels.slice()];
  while (boxes.length < wanted) {
    // Split the box with the widest channel range (ties: the most pixels).
    let best = -1;
    let bestRange = 0;
    let bestShift = 16;
    for (const [i, box] of boxes.entries()) {
      for (const shift of [16, 8, 0]) {
        let lo = 255;
        let hi = 0;
        for (const c of box) {
          const v = channel(c, shift);
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        const range = hi - lo;
        if (range > bestRange || (range === bestRange && best >= 0 && box.length > (boxes[best]?.length ?? 0) && range > 0)) {
          best = i;
          bestRange = range;
          bestShift = shift;
        }
      }
    }
    if (best < 0 || bestRange === 0) break; // Every box is one colour.
    const box = boxes[best] as Uint32Array;
    box.sort((a, b) => channel(a, bestShift) - channel(b, bestShift));
    let mid = box.length >> 1;
    // Don't split between equal values, so each half holds distinct colours.
    const pivot = channel(box[mid] ?? 0, bestShift);
    while (mid > 0 && channel(box[mid - 1] ?? 0, bestShift) === pivot) mid--;
    if (mid === 0) {
      mid = box.length >> 1;
      while (mid < box.length && channel(box[mid] ?? 0, bestShift) === pivot) mid++;
    }
    boxes = [...boxes.slice(0, best), box.subarray(0, mid), box.subarray(mid), ...boxes.slice(best + 1)];
  }
  const colors = boxes.filter((box) => box.length > 0).map((box) => ({ ...representative(box), share: box.length / pixels.length }));
  return colors.sort((a, b) => b.share - a.share);
}

/**
 * A colour that is really in the box: the average of its most common shade
 * (32 levels per channel). A plain average of a box that spans a gradient is
 * a muddy colour found nowhere in the picture.
 */
function representative(box: Uint32Array): { r: number; g: number; b: number; hex: string } {
  const buckets = new Map<number, [number, number, number, number]>();
  let best: [number, number, number, number] | undefined;
  for (const c of box) {
    const r = channel(c, 16);
    const g = channel(c, 8);
    const b = channel(c, 0);
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = [0, 0, 0, 0];
      buckets.set(key, bucket);
    }
    bucket[0]++;
    bucket[1] += r;
    bucket[2] += g;
    bucket[3] += b;
    if (!best || bucket[0] > best[0]) best = bucket;
  }
  const [n, r, g, b] = best ?? [1, 0, 0, 0];
  const [rr, gg, bb] = [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  return { r: rr, g: gg, b: bb, hex: toHex(rr, gg, bb) };
}

/** CSS custom properties: `--color-1: #aabbcc;` … */
export function paletteCss(colors: PaletteColor[], prefix = 'color'): string {
  return `:root {\n${colors.map((c, i) => `  --${prefix}-${i + 1}: ${c.hex};`).join('\n')}\n}\n`;
}

/** Black or white, whichever reads better on this colour. */
export function textColorOn(c: { r: number; g: number; b: number }): '#000000' | '#ffffff' {
  const lum = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lum(c.r) + 0.7152 * lum(c.g) + 0.0722 * lum(c.b);
  return l > 0.179 ? '#000000' : '#ffffff';
}
