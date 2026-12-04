import { StandardFonts } from 'pdf-lib';
import { EngineError } from '../types';
import { drawCenteredImage, drawCenteredText, encodableText, loadPdf, parseHexColor, parsePageRange, visibleSize } from './common';

/** Add Watermark: stamp a line of text, or a logo, on some or all pages of a PDF. */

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
  /** A logo instead of the text: PNG or JPEG bytes. */
  logo?: { bytes: Uint8Array; kind: 'png' | 'jpg' };
  /** Logo width as a percentage of the page width. */
  logoScale?: number;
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
  const opacity = Math.min(1, Math.max(0, options.opacity));
  const pages = doc.getPages();

  // What one copy of the mark is: its size on a page, and how to draw it.
  type Mark = {
    size: (pageWidth: number) => { w: number; h: number };
    /** Space between copies when tiled, along and across the mark. */
    gap: (w: number, h: number) => { x: number; y: number };
    draw: (page: (typeof pages)[number], cx: number, cy: number, angle: number, scale: number, pageWidth: number) => void;
  };
  let mark: Mark;
  if (options.logo) {
    const image =
      options.logo.kind === 'png' ? await doc.embedPng(options.logo.bytes) : await doc.embedJpg(options.logo.bytes);
    const pct = Math.min(100, Math.max(2, options.logoScale ?? 30)) / 100;
    const size = (pageWidth: number) => {
      const w = pageWidth * pct;
      return { w, h: (w * image.height) / image.width };
    };
    mark = {
      size,
      gap: (w, h) => ({ x: Math.max(h, w * 0.3), y: h }),
      draw: (page, cx, cy, angle, scale, pageWidth) => {
        const { w, h } = size(pageWidth);
        drawCenteredImage(page, image, { width: w * scale, height: h * scale, cx, cy, angle, opacity });
      },
    };
  } else {
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const text = encodableText(font, options.text.replace(/\s+/g, ' ').trim());
    if (!text) {
      throw new EngineError(
        'INVALID_OPTIONS',
        options.text.trim() ? 'The watermark can only use Latin letters, numbers and common symbols.' : 'Type the watermark text first.',
      );
    }
    const fontSize = Math.min(400, Math.max(4, options.fontSize || 48));
    const color = parseHexColor(options.color);
    mark = {
      size: () => ({ w: font.widthOfTextAtSize(text, fontSize), h: font.heightAtSize(fontSize, { descender: false }) }),
      gap: (_w, h) => ({ x: fontSize * 2, y: h * 4 }),
      draw: (page, cx, cy, angle, scale) =>
        drawCenteredText(page, text, { font, size: fontSize * scale, cx, cy, angle, color, opacity }),
    };
  }

  for (const index of parsePageRange(options.pages, pages.length)) {
    const page = pages[index];
    if (!page) continue;
    const { width, height } = visibleSize(page);
    const { w: markWidth, h: markHeight } = mark.size(width);
    const draw = (cx: number, cy: number, angle = 0, scale = 1) => mark.draw(page, cx, cy, angle, scale, width);

    switch (options.position) {
      case 'diagonal': {
        // Corner to corner, shrunk if it would run off the page.
        const angle = (Math.atan2(height, width) * 180) / Math.PI;
        const fit = Math.min(1, (Math.hypot(width, height) * 0.85) / markWidth);
        draw(width / 2, height / 2, angle, fit);
        break;
      }
      case 'tiled': {
        const rad = (options.angle * Math.PI) / 180;
        const gap = mark.gap(markWidth, markHeight);
        const stepX = markWidth + gap.x;
        const stepY = markHeight + gap.y;
        const diag = Math.hypot(width, height);
        const nx = Math.ceil(diag / stepX) + 1;
        const ny = Math.ceil(diag / stepY) + 1;
        for (let j = -ny; j <= ny; j++) {
          for (let i = -nx; i <= nx; i++) {
            // A brick pattern along the mark's direction, centred on the page.
            const u = (i + (j % 2 ? 0.5 : 0)) * stepX;
            const v = j * stepY;
            const cx = width / 2 + u * Math.cos(rad) - v * Math.sin(rad);
            const cy = height / 2 + u * Math.sin(rad) + v * Math.cos(rad);
            const reach = Math.max(markWidth, markHeight) / 2;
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
        const cx = left ? CORNER_MARGIN + markWidth / 2 : width - CORNER_MARGIN - markWidth / 2;
        const cy = top ? height - CORNER_MARGIN - markHeight / 2 : CORNER_MARGIN + markHeight / 2;
        draw(cx, cy);
        break;
      }
      default:
        draw(width / 2, height / 2, options.logo ? 0 : options.angle);
    }
  }
  return doc.save();
}
