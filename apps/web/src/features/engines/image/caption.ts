import { EngineError } from '../types';
import { context2d, makeCanvas, parseHexColor } from './canvas';
import { roundedRectPath } from './frame';
import { canvasToolEngine, type ToolOptions } from './pipeline';

/**
 * Text or a caption on a photo: font, size, colour, position, an optional
 * box behind the text and an outline. The text is only ever drawn with
 * fillText, never parsed as markup.
 */

export const MAX_CAPTION_CHARS = 300;

export type CaptionPosition = 'top' | 'center' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
const POSITIONS = new Set<CaptionPosition>(['top', 'center', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right']);

export const CAPTION_FONTS: Record<string, { family: string; weight: number; load?: () => Promise<unknown> }> = {
  sans: { family: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif', weight: 600 },
  serif: { family: 'Georgia, "Times New Roman", Times, serif', weight: 700 },
  mono: { family: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace', weight: 500 },
  handwriting: {
    family: '"Dancing Script", cursive',
    weight: 600,
    load: () => import('@fontsource/dancing-script/600.css'),
  },
};

const TEXT_COLORS: Record<string, string> = { white: '#ffffff', black: '#000000', yellow: '#facc15' };

/** Box styles: colour and opacity. */
const BOXES: Record<string, [string, number] | null> = {
  none: null,
  dark: ['#000000', 0.55],
  light: ['#ffffff', 0.7],
  black: ['#000000', 1],
  white: ['#ffffff', 1],
};

/** Outline thickness as a share of the font size. */
const OUTLINES: Record<string, number> = { none: 0, thin: 0.06, thick: 0.12 };

/**
 * Control characters, line separators and bidi overrides out (they could hide
 * or reorder text), whitespace runs to one space, cut to the limit. Emoji
 * joiners stay.
 */
export function cleanCaption(text: string): string {
  return [...text.replace(/[\p{Cc}\u2028\u2029\u200B\u202A-\u202E\u2066-\u2069\uFEFF]+/gu, ' ').replace(/\s+/g, ' ').trim()]
    .slice(0, MAX_CAPTION_CHARS)
    .join('');
}

/**
 * Break `text` into lines no wider than `maxWidth`, as `measure` sees it.
 * A word too long for a line on its own is broken between characters.
 */
export function wrapLines(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    if (measure(word) <= maxWidth) {
      line = word;
      continue;
    }
    // Break the long word.
    let piece = '';
    for (const ch of word) {
      if (piece && measure(piece + ch) > maxWidth) {
        lines.push(piece);
        piece = ch;
      } else {
        piece += ch;
      }
    }
    line = piece;
  }
  if (line) lines.push(line);
  return lines;
}

/** Where the block of text goes: its left/top corner, and how lines align within it. */
export function captionBlock(
  width: number,
  height: number,
  blockW: number,
  blockH: number,
  position: CaptionPosition,
  margin: number,
): { x: number; y: number; align: 'left' | 'center' | 'right' } {
  const vertical = position.startsWith('top') ? 'top' : position.startsWith('bottom') ? 'bottom' : 'center';
  const horizontal = position.endsWith('left') ? 'left' : position.endsWith('right') ? 'right' : 'center';
  const y = vertical === 'top' ? margin : vertical === 'bottom' ? height - margin - blockH : (height - blockH) / 2;
  const x = horizontal === 'left' ? margin : horizontal === 'right' ? width - margin - blockW : (width - blockW) / 2;
  return { x, y, align: horizontal };
}

function color(choice: string, custom: string, table: Record<string, string>, label: string): string {
  if (choice === 'custom') {
    const hex = parseHexColor(custom);
    if (!hex) throw new EngineError('INVALID_OPTIONS', `${label}: "${custom}" isn't a colour. Use a hex code such as #ff8800.`);
    return hex;
  }
  return table[choice] ?? '#ffffff';
}

/** Black or white, whichever stands out more against `hex`. */
export function contrastingColor(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const luma = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return luma > 140 ? '#000000' : '#ffffff';
}

function captionLayout(
  c2d: CanvasRenderingContext2D,
  text: string,
  font: { family: string; weight: number },
  fontPx: number,
  width: number,
  margin: number,
  boxed: boolean,
): { lines: string[]; lineH: number; pad: number; blockW: number; blockH: number } {
  c2d.font = `${font.weight} ${fontPx}px ${font.family}`;
  const pad = boxed ? fontPx * 0.35 : 0;
  const lineH = fontPx * 1.25;
  const maxTextW = Math.max(fontPx, width - margin * 2 - pad * 2);
  const lines = wrapLines(text, maxTextW, (s) => c2d.measureText(s).width);
  const textW = Math.max(...lines.map((l) => c2d.measureText(l).width));
  return { lines, lineH, pad, blockW: textW + pad * 2, blockH: lines.length * lineH + pad * 2 };
}

export async function renderCaption(source: HTMLCanvasElement, options: ToolOptions): Promise<HTMLCanvasElement> {
  const text = cleanCaption(String(options.text ?? ''));
  if (!text) throw new EngineError('INVALID_OPTIONS', 'Type the text to add.');
  const position = POSITIONS.has(options.position as CaptionPosition) ? (options.position as CaptionPosition) : 'bottom';
  const font = CAPTION_FONTS[String(options.font)] ?? CAPTION_FONTS.sans;
  if (!font) throw new EngineError('INVALID_OPTIONS', 'Pick a font.');
  const fill = color(String(options.color ?? 'white'), String(options.customColor ?? ''), TEXT_COLORS, 'Text colour');
  const boxChoice = String(options.box ?? 'none');
  const box: [string, number] | null =
    boxChoice === 'custom' ? [color('custom', String(options.customBox ?? ''), {}, 'Box colour'), 0.85] : (BOXES[boxChoice] ?? null);
  const outline = OUTLINES[String(options.outline ?? 'none')] ?? 0;
  const sizePct = Math.min(25, Math.max(2, Number(options.size) || 7));

  const { width, height } = source;
  const out = makeCanvas(width, height);
  const c2d = context2d(out);
  c2d.drawImage(source, 0, 0);

  const short = Math.min(width, height);
  const margin = short * 0.04;
  if (font.load) await font.load().catch(() => undefined);
  let fontPx = Math.max(8, (short * sizePct) / 100);
  // Wait for the web font, or the first preview would use a fallback.
  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.load(`${font.weight} ${fontPx}px ${font.family}`, text).catch(() => undefined);
  }
  // Shrink the text until the block fits inside the margins.
  let layout = captionLayout(c2d, text, font, fontPx, width, margin, Boolean(box));
  for (let i = 0; i < 12 && layout.blockH > height - margin * 2 && fontPx > 8; i++) {
    fontPx = Math.max(8, fontPx * 0.85);
    layout = captionLayout(c2d, text, font, fontPx, width, margin, Boolean(box));
  }
  const { lines, lineH, pad, blockW, blockH } = layout;
  const place = captionBlock(width, height, blockW, blockH, position, margin);

  if (box) {
    c2d.save();
    c2d.globalAlpha = box[1];
    c2d.fillStyle = box[0];
    roundedRectPath(c2d, place.x, place.y, blockW, blockH, fontPx * 0.25);
    c2d.fill();
    c2d.restore();
  }

  c2d.textBaseline = 'middle';
  c2d.textAlign = place.align;
  const lineX = place.align === 'left' ? place.x + pad : place.align === 'right' ? place.x + blockW - pad : place.x + blockW / 2;
  c2d.lineJoin = 'round';
  c2d.miterLimit = 2;
  for (const [i, line] of lines.entries()) {
    const y = place.y + pad + lineH * (i + 0.5);
    if (outline > 0) {
      c2d.lineWidth = fontPx * outline * 2; // Half of a stroke is under the fill.
      c2d.strokeStyle = contrastingColor(fill);
      c2d.strokeText(line, lineX, y);
    }
    c2d.fillStyle = fill;
    c2d.fillText(line, lineX, y);
  }
  return out;
}

export const captionEngine = canvasToolEngine('image-caption', renderCaption, 'caption');
