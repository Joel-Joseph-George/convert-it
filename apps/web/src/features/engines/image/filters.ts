import { context2d, makeCanvas } from './canvas';
import { canvasToolEngine, type ToolOptions } from './pipeline';

/**
 * Photo filters: an effect (grayscale, sepia, invert) plus brightness,
 * contrast and saturation. Done on the pixels rather than with the canvas
 * `filter` property, which Safari only gained recently.
 */

export type FilterEffect = 'none' | 'grayscale' | 'sepia' | 'invert';

export interface FilterSettings {
  effect: FilterEffect;
  /** -100 to 100; 0 leaves the photo as it is. */
  brightness: number;
  contrast: number;
  saturation: number;
}

const EFFECTS = new Set<FilterEffect>(['none', 'grayscale', 'sepia', 'invert']);

function percent(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(100, Math.max(-100, n)) : 0;
}

export function filterSettings(options: ToolOptions): FilterSettings {
  const effect = String(options.effect ?? 'none') as FilterEffect;
  return {
    effect: EFFECTS.has(effect) ? effect : 'none',
    brightness: percent(options.brightness),
    contrast: percent(options.contrast),
    saturation: percent(options.saturation),
  };
}

export function isIdentity(s: FilterSettings): boolean {
  return s.effect === 'none' && s.brightness === 0 && s.contrast === 0 && s.saturation === 0;
}

/**
 * A lookup table for brightness then contrast, like CSS brightness() and
 * contrast(): -100 is black (or flat grey), +100 twice as bright (or contrasty).
 */
export function toneTable(brightness: number, contrast: number): Uint8ClampedArray {
  const b = 1 + brightness / 100;
  const c = 1 + contrast / 100;
  const table = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) table[v] = Math.round((v * b - 127.5) * c + 127.5);
  return table;
}

/** Apply the filters to RGBA pixels in place. Alpha is left alone. */
export function applyFilters(data: Uint8ClampedArray, s: FilterSettings): void {
  if (isIdentity(s)) return;
  const tone = toneTable(s.brightness, s.contrast);
  const sat = 1 + s.saturation / 100;
  for (let i = 0; i < data.length; i += 4) {
    let r = tone[data[i] ?? 0] ?? 0;
    let g = tone[data[i + 1] ?? 0] ?? 0;
    let b = tone[data[i + 2] ?? 0] ?? 0;
    if (sat !== 1) {
      // Rec. 709 luma, as CSS saturate() uses.
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = y + (r - y) * sat;
      g = y + (g - y) * sat;
      b = y + (b - y) * sat;
    }
    switch (s.effect) {
      case 'grayscale': {
        const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = g = b = y;
        break;
      }
      case 'sepia': {
        // The matrix CSS sepia(1) uses.
        const sr = 0.393 * r + 0.769 * g + 0.189 * b;
        const sg = 0.349 * r + 0.686 * g + 0.168 * b;
        const sb = 0.272 * r + 0.534 * g + 0.131 * b;
        r = sr;
        g = sg;
        b = sb;
        break;
      }
      case 'invert':
        r = 255 - r;
        g = 255 - g;
        b = 255 - b;
        break;
      default:
        break;
    }
    // A Uint8ClampedArray rounds and clamps on write.
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}

export function renderFilters(source: HTMLCanvasElement, options: ToolOptions): HTMLCanvasElement {
  const settings = filterSettings(options);
  const out = makeCanvas(source.width, source.height);
  const c2d = context2d(out, true);
  c2d.drawImage(source, 0, 0);
  if (isIdentity(settings)) return out;
  const image = c2d.getImageData(0, 0, out.width, out.height);
  applyFilters(image.data, settings);
  c2d.putImageData(image, 0, 0);
  return out;
}

export const filtersEngine = canvasToolEngine('image-filters', renderFilters, 'filtered');
