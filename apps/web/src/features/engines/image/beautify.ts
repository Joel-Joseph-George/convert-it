import { EngineError } from '../types';
import { context2d, makeCanvas, parseHexColor } from './canvas';
import { roundedRectPath } from './frame';
import { fitScale } from './limits';
import { canvasToolEngine, type ToolOptions } from './pipeline';

/**
 * Screenshot beautifier: the screenshot on a solid or gradient background,
 * with padding, rounded corners, a shadow and an optional window frame.
 */

/** Gradient backgrounds: top-left to bottom-right colour stops. */
export const GRADIENTS: Record<string, [string, string]> = {
  ocean: ['#2563eb', '#06b6d4'],
  sunset: ['#f97316', '#db2777'],
  mint: ['#10b981', '#a3e635'],
  lavender: ['#8b5cf6', '#ec4899'],
  slate: ['#334155', '#0f172a'],
  sand: ['#fde68a', '#fca5a5'],
};

const SOLIDS: Record<string, string | null> = { white: '#ffffff', black: '#000000', transparent: null };

export type FrameKind = 'none' | 'light' | 'dark';

export interface BeautifyGeometry {
  width: number;
  height: number;
  /** Where the window (title bar and screenshot) goes. */
  window: { x: number; y: number; w: number; h: number };
  titleBar: number;
  radius: number;
  shadowBlur: number;
  shadowOffset: number;
}

/**
 * Sizes for a `w` × `h` screenshot. Padding and radius are a share of the
 * screenshot's longer and shorter side, so a phone screenshot and a desktop
 * one look alike.
 */
export function beautifyGeometry(
  w: number,
  h: number,
  paddingPct: number,
  radiusPct: number,
  frame: FrameKind,
  shadow: 'none' | 'soft' | 'strong',
): BeautifyGeometry {
  if (!(w > 0 && h > 0)) throw new EngineError('FILE_CORRUPT', 'The image is empty.');
  if (!Number.isFinite(paddingPct)) paddingPct = 0;
  if (!Number.isFinite(radiusPct)) radiusPct = 0;
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  const pad = Math.round((Math.min(30, Math.max(0, paddingPct)) / 100) * long);
  const titleBar = frame === 'none' ? 0 : Math.max(16, Math.round(short * 0.045));
  const winH = h + titleBar;
  const radius = (Math.min(20, Math.max(0, radiusPct)) / 100) * short;
  const shadowBlur = shadow === 'none' ? 0 : Math.round(long * (shadow === 'strong' ? 0.05 : 0.025));
  const shadowOffset = shadow === 'none' ? 0 : Math.round(shadowBlur * 0.4);
  return { width: w + pad * 2, height: winH + pad * 2, window: { x: pad, y: pad, w, h: winH }, titleBar, radius, shadowBlur, shadowOffset };
}

function background(c2d: CanvasRenderingContext2D, width: number, height: number, choice: string, custom: string): void {
  const gradient = GRADIENTS[choice];
  if (gradient) {
    const g = c2d.createLinearGradient(0, 0, width, height);
    g.addColorStop(0, gradient[0]);
    g.addColorStop(1, gradient[1]);
    c2d.fillStyle = g;
    c2d.fillRect(0, 0, width, height);
    return;
  }
  let fill: string | null;
  if (choice === 'custom') {
    fill = parseHexColor(custom);
    if (!fill) throw new EngineError('INVALID_OPTIONS', `Background colour: "${custom}" isn't a colour. Use a hex code such as #0f172a.`);
  } else {
    fill = choice in SOLIDS ? (SOLIDS[choice] ?? null) : '#ffffff';
  }
  if (fill) {
    c2d.fillStyle = fill;
    c2d.fillRect(0, 0, width, height);
  }
}

/** A number setting, or `fallback` when it isn't a finite number (a hand-edited or old saved setting). */
function finite(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function renderBeautify(source: HTMLCanvasElement, options: ToolOptions): HTMLCanvasElement {
  const frame: FrameKind = options.frame === 'light' || options.frame === 'dark' ? options.frame : 'none';
  const shadow = options.shadow === 'none' || options.shadow === 'strong' ? options.shadow : 'soft';
  const geo = beautifyGeometry(source.width, source.height, finite(options.padding, 8), finite(options.radius, 2), frame, shadow);
  const k = fitScale(geo.width, geo.height);
  const out = makeCanvas(geo.width * k, geo.height * k);
  const c2d = context2d(out);
  c2d.scale(k, k);
  background(c2d, geo.width, geo.height, String(options.background ?? 'ocean'), String(options.customBackground ?? ''));

  const { x, y, w, h } = geo.window;
  if (geo.shadowBlur > 0) {
    c2d.save();
    // The blur is in device pixels, not affected by scale().
    c2d.shadowColor = shadow === 'strong' ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.28)';
    c2d.shadowBlur = geo.shadowBlur * k;
    c2d.shadowOffsetY = geo.shadowOffset * k;
    c2d.fillStyle = frame === 'dark' ? '#1f2937' : '#ffffff';
    roundedRectPath(c2d, x, y, w, h, geo.radius);
    c2d.fill();
    c2d.restore();
  }

  c2d.save();
  roundedRectPath(c2d, x, y, w, h, geo.radius);
  c2d.clip();
  if (frame !== 'none') {
    c2d.fillStyle = frame === 'dark' ? '#1f2937' : '#f3f4f6';
    c2d.fillRect(x, y, w, geo.titleBar);
    // The three window buttons.
    const r = geo.titleBar * 0.18;
    const colors = ['#ff5f57', '#febc2e', '#28c840'];
    for (const [i, color] of colors.entries()) {
      c2d.beginPath();
      c2d.arc(x + geo.titleBar * 0.55 + i * r * 3.3, y + geo.titleBar / 2, r, 0, Math.PI * 2);
      c2d.fillStyle = color;
      c2d.fill();
    }
  }
  c2d.drawImage(source, x, y + geo.titleBar, w, h - geo.titleBar);
  c2d.restore();
  return out;
}

export const beautifyEngine = canvasToolEngine('image-beautify', renderBeautify, 'beautified');
