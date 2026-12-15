/** PDF to PowerPoint: each page becomes a slide holding a picture of the page. */

export type SlideSize = 'page' | 'wide' | 'standard';

/** PowerPoint accepts slides from 1 to 56 inches a side. */
const MIN_INCHES = 1;
const MAX_INCHES = 56;
/** Most pages in one presentation: every page picture stays in memory until the file is written. */
export const MAX_PPTX_PAGES = 300;

export interface Inches {
  width: number;
  height: number;
}

/** Slide size in inches: the first page's size (kept within PowerPoint's limits), 16:9 or 4:3. */
export function slideInches(size: SlideSize, firstPagePt: { width: number; height: number }): Inches {
  if (size === 'wide') return { width: 13.333, height: 7.5 };
  if (size === 'standard') return { width: 10, height: 7.5 };
  let width = Math.max(firstPagePt.width, 1) / 72;
  let height = Math.max(firstPagePt.height, 1) / 72;
  const down = Math.min(1, MAX_INCHES / width, MAX_INCHES / height);
  width *= down;
  height *= down;
  const up = Math.max(1, MIN_INCHES / width, MIN_INCHES / height);
  width = Math.min(MAX_INCHES, width * up);
  height = Math.min(MAX_INCHES, height * up);
  return { width: Math.round(width * 1000) / 1000, height: Math.round(height * 1000) / 1000 };
}

/** The largest box with the picture's shape that fits the slide, centred. */
export function fitOnSlide(
  pictureWidth: number,
  pictureHeight: number,
  slide: Inches,
): { x: number; y: number; w: number; h: number } {
  const scale = Math.min(slide.width / pictureWidth, slide.height / pictureHeight);
  const w = pictureWidth * scale;
  const h = pictureHeight * scale;
  return { x: (slide.width - w) / 2, y: (slide.height - h) / 2, w, h };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export interface SlidePicture {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

/** Write a .pptx with one slide per picture. */
export async function buildPptx(pictures: SlidePicture[], slide: Inches, title: string): Promise<Uint8Array> {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'PDF', width: slide.width, height: slide.height });
  pptx.layout = 'PDF';
  pptx.title = title;
  pptx.author = '';
  pptx.company = '';
  pptx.subject = '';
  for (const picture of pictures) {
    const s = pptx.addSlide();
    s.background = { color: 'FFFFFF' };
    s.addImage({ data: `image/jpeg;base64,${bytesToBase64(picture.jpeg)}`, ...fitOnSlide(picture.width, picture.height, slide) });
  }
  const out = await pptx.write({ outputType: 'uint8array', compression: true });
  if (!(out instanceof Uint8Array)) throw new Error('Could not write the presentation.');
  return out;
}
