import { StandardFonts } from 'pdf-lib';
import { EngineError } from '../types';
import { drawCenteredText, encodableText, loadPdf, parseHexColor, parsePageRange, visibleSize } from './common';

/** Add Watermark: stamp a line of text on some or all pages of a PDF. */

export type WatermarkPosition =
  | 'center'
  | 'diagonal'
  | 'tiled'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export interface WatermarkOptions {
  text: string;
  fontSize: number;
  /** 0–1. */
  opacity: number;
  /** "#rrggbb". */
  color: string;
  /** Degrees counter-clockwise, for the centre and tiled layouts. */
  angle: number;
  position: WatermarkPosition;
  /** "1-3, 5"; empty for every page. */
  pages: string;
}

export const COLORS: Record<string, string> = {
  grey: '#808080',
  black: '#000000',
  red: '#c62828',
  blue: '#1565c0',
  green: '#2e7d32',
};

const CORNER_MARGIN = 36;

export async function addWatermark(input: ArrayBuffer | Uint8Array, options: WatermarkOptions, name?: string): Promise<Uint8Array> {
  const doc = await loadPdf(input, name);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const text = encodableText(font, options.text.replace(/\s+/g, ' ').trim());
  if (!text) {
    throw new EngineError(
      'INVALID_OPTIONS',
      options.text.trim() ? 'The watermark can only use Latin letters, numbers and common symbols.' : 'Type the watermark text first.',
    );
  }
  const size = Math.min(400, Math.max(4, options.fontSize || 48));
  const color = parseHexColor(options.color);
  const opacity = Math.min(1, Math.max(0, options.opacity));
  const pages = doc.getPages();

  for (const index of parsePageRange(options.pages, pages.length)) {
    const page = pages[index];
    if (!page) continue;
    const { width, height } = visibleSize(page);
    const textWidth = font.widthOfTextAtSize(text, size);
    const textHeight = font.heightAtSize(size, { descender: false });
    const draw = (cx: number, cy: number, angle = 0) =>
      drawCenteredText(page, text, { font, size, cx, cy, angle, color, opacity });

    switch (options.position) {
      case 'diagonal': {
        // Corner to corner, shrunk if it would run off the page.
        const angle = (Math.atan2(height, width) * 180) / Math.PI;
        const fit = Math.min(1, (Math.hypot(width, height) * 0.85) / textWidth);
        drawCenteredText(page, text, { font, size: size * fit, cx: width / 2, cy: height / 2, angle, color, opacity });
        break;
      }
      case 'tiled': {
        const rad = (options.angle * Math.PI) / 180;
        const stepX = textWidth + size * 2;
        const stepY = textHeight * 5;
        const diag = Math.hypot(width, height);
        const nx = Math.ceil(diag / stepX) + 1;
        const ny = Math.ceil(diag / stepY) + 1;
        for (let j = -ny; j <= ny; j++) {
          for (let i = -nx; i <= nx; i++) {
            // A brick pattern along the text's direction, centred on the page.
            const u = (i + (j % 2 ? 0.5 : 0)) * stepX;
            const v = j * stepY;
            const cx = width / 2 + u * Math.cos(rad) - v * Math.sin(rad);
            const cy = height / 2 + u * Math.sin(rad) + v * Math.cos(rad);
            const reach = textWidth / 2;
            if (cx < -reach || cx > width + reach || cy < -reach || cy > height + reach) continue;
            draw(cx, cy, options.angle);
          }
        }
        break;
      }
      case 'top-left':
      case 'top-right':
      case 'bottom-left':
      case 'bottom-right': {
        const left = options.position.endsWith('left');
        const top = options.position.startsWith('top');
        const cx = left ? CORNER_MARGIN + textWidth / 2 : width - CORNER_MARGIN - textWidth / 2;
        const cy = top ? height - CORNER_MARGIN - textHeight / 2 : CORNER_MARGIN + textHeight / 2;
        draw(cx, cy);
        break;
      }
      default:
        draw(width / 2, height / 2, options.angle);
    }
  }
  return doc.save();
}
