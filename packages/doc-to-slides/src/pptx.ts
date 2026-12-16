import type PptxGenJS from 'pptxgenjs';
import { agendaColumns, agendaItems, bulletFontSize, slideMedia, themeById, type Deck, type Theme, type ThemeId } from './deck.js';
import { imageSize } from './imageSize.js';

// LAYOUT_WIDE is 13.333 × 7.5 inches (16:9).
const W = 13.333;
const MARGIN = 0.6;
const BODY_Y = 1.75;
const BODY_H = 5.25;
const MEDIA_W = 4.6;
const FONT = 'Arial';

/** Fits a w × h picture inside a box, keeping its shape, centred. */
function fit(w: number, h: number, box: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const scale = Math.min(box.w / w, box.h / h);
  const fw = w * scale;
  const fh = h * scale;
  return { x: box.x + (box.w - fw) / 2, y: box.y + (box.h - fh) / 2, w: fw, h: fh };
}

function addTitle(slide: PptxGenJS.Slide, pptx: PptxGenJS, text: string, theme: Theme): void {
  slide.background = { color: theme.background };
  slide.addText(text, {
    x: MARGIN, y: 0.45, w: W - MARGIN * 2, h: 1.0,
    fontFace: FONT, fontSize: 30, bold: true, color: theme.title, valign: 'middle', fit: 'shrink',
  });
  slide.addShape(pptx.ShapeType.rect, { x: MARGIN, y: 1.5, w: 0.9, h: 0.06, fill: { color: theme.accent }, line: { color: theme.accent } });
}

function addAgenda(pptx: PptxGenJS, items: string[], theme: Theme): void {
  if (!items.length) return;
  const slide = pptx.addSlide();
  addTitle(slide, pptx, 'Agenda', theme);
  const cols = agendaColumns(items);
  const colW = (W - MARGIN * 2 - 0.4 * (cols.length - 1)) / cols.length;
  let n = 0;
  cols.forEach((col, ci) => {
    slide.addText(
      col.map((text) => ({ text: `${++n}.  ${text}`, options: { paraSpaceAfter: 14, breakLine: true } })),
      { x: MARGIN + ci * (colW + 0.4), y: BODY_Y, w: colW, h: BODY_H, fontFace: FONT, fontSize: items.length > 10 ? 18 : 22, color: theme.text, valign: 'top', fit: 'shrink' },
    );
  });
}

export interface PptxOptions {
  /** Colours: 'light' (default), 'dark' or 'warm'. */
  theme?: ThemeId;
}

/** The media type of a .pptx file, for a Blob or a download. */
export const PPTX_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/**
 * Writes the deck as a .pptx (16:9): a title slide, an optional agenda, then
 * one slide per entry with its bullets, picture or table, and speaker notes.
 * Works in the browser and in Node; returns the file's bytes.
 */
export async function buildPptx(deck: Deck, options: PptxOptions = {}): Promise<Uint8Array<ArrayBuffer>> {
  const theme = themeById(options.theme ?? 'light');
  const mod = await import('pptxgenjs');
  const Pptx = ((mod as { default?: typeof PptxGenJS }).default ?? mod) as typeof PptxGenJS;
  const pptx = new Pptx();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = deck.title;

  const cover = pptx.addSlide();
  cover.background = { color: theme.background };
  cover.addShape(pptx.ShapeType.rect, { x: MARGIN, y: 3.05, w: 1.2, h: 0.08, fill: { color: theme.accent }, line: { color: theme.accent } });
  cover.addText(deck.title || 'Presentation', {
    x: MARGIN, y: 3.25, w: W - MARGIN * 2, h: 1.6,
    fontFace: FONT, fontSize: 40, bold: true, color: theme.title, valign: 'top', fit: 'shrink',
  });
  if (deck.subtitle.trim()) {
    cover.addText(deck.subtitle, {
      x: MARGIN, y: 4.9, w: W - MARGIN * 2, h: 0.8,
      fontFace: FONT, fontSize: 20, color: theme.text, valign: 'top', fit: 'shrink',
    });
  }

  if (deck.agenda) addAgenda(pptx, agendaItems(deck), theme);

  for (const s of deck.slides) {
    const slide = pptx.addSlide();
    addTitle(slide, pptx, s.title, theme);

    const { image, table } = slideMedia(s);
    const hasMedia = Boolean(image || table);
    const bullets = s.bullets.map((b) => b.trim()).filter(Boolean);
    const textW = hasMedia ? W - MARGIN * 3 - MEDIA_W : W - MARGIN * 2;
    const mediaBox = { x: W - MARGIN - MEDIA_W, y: BODY_Y, w: MEDIA_W, h: BODY_H };

    if (bullets.length) {
      slide.addText(
        bullets.map((b) => ({ text: b, options: { bullet: { indent: 22 }, paraSpaceAfter: 12 } })),
        {
          x: MARGIN, y: BODY_Y, w: hasMedia && bullets.length ? textW : W - MARGIN * 2, h: BODY_H,
          fontFace: FONT, fontSize: bulletFontSize(bullets, hasMedia), color: theme.text, valign: 'top', fit: 'shrink',
        },
      );
    }
    const box = bullets.length ? mediaBox : { x: MARGIN, y: BODY_Y, w: W - MARGIN * 2, h: BODY_H };
    if (image) {
      const size = imageSize(image.src);
      slide.addImage({ data: image.src, altText: image.alt, ...fit(size.w, size.h, box) });
    } else if (table) {
      const cols = Math.max(...table.rows.map((r) => r.length));
      slide.addTable(
        table.rows.map((row, ri) =>
          Array.from({ length: cols }, (_, ci) => ({
            text: row[ci] ?? '',
            options: ri === 0 ? { bold: true, color: theme.background, fill: { color: theme.accent } } : { color: theme.text },
          })),
        ),
        { x: box.x, y: box.y, w: box.w, fontFace: FONT, fontSize: bullets.length ? 12 : 16, border: { type: 'solid', pt: 0.5, color: theme.text }, autoPage: false },
      );
    }
    if (s.notes.trim()) slide.addNotes(s.notes);
  }

  return (await pptx.write({ outputType: 'uint8array' })) as Uint8Array<ArrayBuffer>;
}
