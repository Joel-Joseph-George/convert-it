/**
 * Colour parsing and conversion for the Colour Converter: HEX, RGB, HSL, HSV,
 * CMYK and OKLCH, plus the WCAG 2.x contrast ratio. Channels are 0–255 sRGB
 * with alpha 0–1.
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round = (v: number, d = 0): number => {
  const f = 10 ** d;
  return Math.round(v * f) / f;
};

const toLinear = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (l: number): number => 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055);

/** A number with an optional % (of `full`) or angle unit (deg, turn, rad, grad → degrees). */
function num(token: string | undefined, full = 1): number {
  if (token === undefined) return NaN;
  const t = token.trim().toLowerCase();
  if (t === 'none') return 0;
  const n = parseFloat(t);
  if (t.endsWith('%')) return (n / 100) * full;
  if (t.endsWith('turn')) return n * 360;
  if (t.endsWith('grad')) return n * 0.9;
  if (t.endsWith('rad')) return (n * 180) / Math.PI;
  return n;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const k = (n: number): number => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function oklabToRgb(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export function rgbToOklch({ r, g, b }: Rgba): { l: number; c: number; h: number } {
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(A, B);
  const h = c < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return { l: L, c, h };
}

function make(r: number, g: number, b: number, a: number): Rgba | null {
  if (![r, g, b, a].every(Number.isFinite)) return null;
  return { r: clamp(Math.round(r), 0, 255), g: clamp(Math.round(g), 0, 255), b: clamp(Math.round(b), 0, 255), a: clamp(a, 0, 1) };
}

/**
 * Parse a CSS colour: #rgb, #rgba, #rrggbb, #rrggbbaa (the # is optional),
 * rgb()/rgba(), hsl()/hsla() and oklch(), with commas or spaces. Names
 * ("tomato") go through `named` when given (a canvas in the browser).
 */
export function parseColor(input: string, named?: (name: string) => string | null): Rgba | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  const hex = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
    const v = (i: number): number => parseInt(full.slice(i, i + 2), 16);
    return make(v(0), v(2), v(4), full.length === 8 ? v(6) / 255 : 1);
  }
  const fn = /^(rgba?|hsla?|oklch)\(\s*([^)]*)\)$/.exec(s);
  if (fn) {
    const [, name = '', body = ''] = fn;
    const parts = body.split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3 || parts.length > 4) return null;
    const alpha = parts[3] === undefined ? 1 : num(parts[3]);
    if (name.startsWith('rgb')) return make(num(parts[0], 255), num(parts[1], 255), num(parts[2], 255), alpha);
    if (name.startsWith('hsl')) {
      const sat = num(parts[1], 100) / 100;
      const light = num(parts[2], 100) / 100;
      return make(...hslToRgb(num(parts[0]), clamp(sat, 0, 1), clamp(light, 0, 1)), alpha);
    }
    const L = num(parts[0], 1);
    const C = num(parts[1], 0.4);
    const H = (num(parts[2]) * Math.PI) / 180;
    return make(...oklabToRgb(L, C * Math.cos(H), C * Math.sin(H)), alpha);
  }
  if (named && /^[a-z]{3,30}$/.test(s)) {
    const resolved = named(s);
    return resolved && resolved !== s ? parseColor(resolved) : null;
  }
  return null;
}

const hex2 = (n: number): string => n.toString(16).padStart(2, '0');

export function toHex(c: Rgba): string {
  return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${c.a < 1 ? hex2(Math.round(c.a * 255)) : ''}`;
}

export function toHsl({ r, g, b }: Rgba): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l: l * 100 };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === rn ? ((gn - bn) / d) % 6 : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  return { h: (h * 60 + 360) % 360, s: s * 100, l: l * 100 };
}

const alphaPart = (a: number): string => (a < 1 ? ` / ${round(a, 2)}` : '');

/** Every format, as CSS you can paste. */
export function formats(c: Rgba): [string, string][] {
  const hsl = toHsl(c);
  const max = Math.max(c.r, c.g, c.b) / 255;
  const min = Math.min(c.r, c.g, c.b) / 255;
  const v = max;
  const sv = max === 0 ? 0 : (max - min) / max;
  const k = 1 - max;
  const cmyk = k >= 1 ? [0, 0, 0, 100] : [c.r, c.g, c.b].map((x) => round(((1 - x / 255 - k) / (1 - k)) * 100)).concat(round(k * 100));
  const ok = rgbToOklch(c);
  return [
    ['HEX', toHex(c)],
    ['RGB', `rgb(${c.r} ${c.g} ${c.b}${alphaPart(c.a)})`],
    ['HSL', `hsl(${round(hsl.h)} ${round(hsl.s)}% ${round(hsl.l)}%${alphaPart(c.a)})`],
    ['HSV', `hsv(${round(hsl.h)}, ${round(sv * 100)}%, ${round(v * 100)}%)`],
    ['CMYK', `cmyk(${cmyk.map((x) => `${x}%`).join(', ')})`],
    ['OKLCH', `oklch(${round(ok.l * 100, 2)}% ${round(ok.c, 4)} ${round(ok.h, 2)}${alphaPart(c.a)})`],
  ];
}

/** WCAG 2.x relative luminance of an opaque colour. */
export function luminance({ r, g, b }: Rgba): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** Lay a see-through colour over an opaque one. */
export function over(top: Rgba, under: Rgba): Rgba {
  const mix = (t: number, u: number): number => Math.round(t * top.a + u * (1 - top.a));
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: 1 };
}

/** WCAG contrast ratio, 1 to 21. A see-through foreground is laid over the background first. */
export function contrastRatio(fg: Rgba, bg: Rgba): number {
  const solidBg = bg.a < 1 ? over(bg, { r: 255, g: 255, b: 255, a: 1 }) : bg;
  const solidFg = fg.a < 1 ? over(fg, solidBg) : fg;
  const a = luminance(solidFg);
  const b = luminance(solidBg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
