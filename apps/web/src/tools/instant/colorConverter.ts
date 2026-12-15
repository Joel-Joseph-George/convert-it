import { contrastRatio, formats, parseColor, toHex, type Rgba } from './colorMath';
import type { InstantOutput, InstantTool } from './types';

/** Colour names ("tomato") resolved by the browser's canvas, which returns #rrggbb for any it knows. */
function browserNamed(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#010203';
  ctx.fillStyle = name;
  const out = String(ctx.fillStyle);
  return out === '#010203' ? null : out;
}

const read = (value: unknown): Rgba | null => parseColor(String(value ?? ''), browserNamed);

/** WCAG 2.x thresholds: AA 4.5 (normal text) and 3 (large), AAA 7 and 4.5. */
export function wcag(ratio: number): { aaNormal: boolean; aaLarge: boolean; aaaNormal: boolean; aaaLarge: boolean } {
  // Ratios are compared as shown, rounded down to two decimals (4.499 is not AA).
  const r = Math.floor(ratio * 100) / 100;
  return { aaNormal: r >= 4.5, aaLarge: r >= 3, aaaNormal: r >= 7, aaaLarge: r >= 4.5 };
}

const pass = (ok: boolean): string => (ok ? 'Pass' : 'Fail');

export const colorConverter: InstantTool = {
  run(_input, options) {
    const color = read(options.color);
    if (!color) {
      return [{ kind: 'message', tone: 'error', text: 'Enter a colour such as #2563eb, rgb(37 99 235), hsl(221 83% 53%), oklch(54.6% 0.215 262.9) or a name like tomato.' }];
    }
    const out: InstantOutput[] = [{ kind: 'color', label: 'Colour', color: toHex(color), values: formats(color) }];
    const background = read(options.against);
    if (!background) {
      out.push({ kind: 'message', tone: 'info', text: 'Enter a second colour to check the contrast.' });
      return out;
    }
    const ratio = contrastRatio(color, background);
    const w = wcag(ratio);
    out.push(
      { kind: 'color', label: 'Contrast check', color: toHex(color), values: [['Background', toHex(background)]], sample: { background: toHex(background) } },
      {
        kind: 'stats',
        items: [
          { label: 'Contrast ratio', value: `${(Math.floor(ratio * 100) / 100).toFixed(2)}:1` },
          { label: 'AA normal text', value: pass(w.aaNormal) },
          { label: 'AA large text', value: pass(w.aaLarge) },
          { label: 'AAA normal text', value: pass(w.aaaNormal) },
          { label: 'AAA large text', value: pass(w.aaaLarge) },
        ],
      },
    );
    return out;
  },
};
