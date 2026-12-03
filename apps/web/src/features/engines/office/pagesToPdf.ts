import {
  PDFDocument,
  PDFName,
  StandardFonts,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import { zlibSync } from 'fflate';
import { EngineError } from '../types';

/**
 * Turns laid-out HTML pages into a PDF: each page becomes a sharp image, with
 * the page's words written on top as invisible text so it stays selectable and
 * searchable. Browsers have no API to save HTML as a vector PDF without the
 * print dialog, and the print dialog can't run in a batch.
 */

/** A page laid out in the DOM at its real size, in CSS pixels. */
export interface LaidOutPage {
  element: HTMLElement;
  /**
   * The part of the page whose words go into the text layer: only words inside
   * this element, and only where they show inside its box. For a page cut from
   * a long section, that skips the clipped lines and the repeated header and
   * footer copies. Defaults to the whole page.
   */
  textArea?: HTMLElement;
}

interface Word {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Device pixels per CSS pixel. 2 gives about 190 dpi, sharp when printed. */
const RASTER_SCALE = 2;
const JPEG_QUALITY = 0.85;
/** Channels further apart than this count as colour; anything closer is grey anti-aliasing. */
const GREY_TOLERANCE = 24;
/** CSS pixels are 1/96 in, PDF points 1/72 in. */
const PT_PER_PX = 0.75;

/** Every word on the page with its box, relative to the page's top left. */
function collectWords(page: LaidOutPage): Word[] {
  const origin = page.element.getBoundingClientRect();
  const area = (page.textArea ?? page.element).getBoundingClientRect();
  const words: Word[] = [];
  const walker = document.createTreeWalker(page.textArea ?? page.element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const data = node.nodeValue ?? '';
    if (!data.trim()) continue;
    const parent = node.parentElement;
    if (parent) {
      const style = getComputedStyle(parent);
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
    }
    const pattern = /\S+/g;
    for (let match = pattern.exec(data); match; match = pattern.exec(data)) {
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const rects = range.getClientRects();
      // A word broken across lines has several boxes; the first holds most of it.
      const rect = rects[0];
      if (!rect || rect.width < 0.5 || rect.height < 0.5) continue;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      if (cx < area.left || cx > area.right || cy < area.top || cy > area.bottom) continue;
      words.push({
        text: match[0],
        x: rect.left - origin.left,
        y: rect.top - origin.top,
        width: rect.width,
        height: rect.height,
      });
    }
  }
  range.detach();
  return words;
}

/** Helvetica can only write Latin-1-ish text; drop what it can't encode. */
function encodable(font: PDFFont, text: string): string {
  const supported = new Set(font.getCharacterSet());
  return [...text].filter((ch) => supported.has(ch.codePointAt(0) ?? 0)).join('');
}

function drawInvisibleText(page: PDFPage, font: PDFFont, fontKey: PDFName, words: Word[], pageHeightPt: number): void {
  const ops: string[] = ['BT', '3 Tr', `${fontKey.toString()} 1 Tf`];
  for (const word of words) {
    const text = encodable(font, word.text);
    if (!text) continue;
    const size = word.height * PT_PER_PX * 0.8;
    const natural = font.widthOfTextAtSize(text, size);
    if (natural <= 0) continue;
    const stretch = (word.width * PT_PER_PX) / natural;
    const x = word.x * PT_PER_PX;
    // Baseline sits about a fifth of the line box above its bottom.
    const y = pageHeightPt - (word.y + word.height * 0.8) * PT_PER_PX;
    const hex = font.encodeText(`${text} `).toString();
    ops.push(`${(size * stretch).toFixed(3)} 0 0 ${size.toFixed(3)} ${x.toFixed(2)} ${y.toFixed(2)} Tm ${hex} Tj`);
  }
  ops.push('ET');
  if (ops.length <= 4) return;
  const stream = page.doc.context.stream(ops.join('\n'));
  page.node.addContentStream(page.doc.context.register(stream));
}

type PageImage = { kind: 'gray'; bytes: Uint8Array; width: number; height: number } | { kind: 'jpeg'; bytes: Uint8Array };

/**
 * Most document pages are black text on white. Those are stored as lossless
 * greyscale, which is sharper and about a third of the size of a JPEG. Pages
 * with any colour are stored as JPEG.
 */
async function rasterize(element: HTMLElement, width: number, height: number): Promise<PageImage> {
  const { domToCanvas } = await import('modern-screenshot');
  const canvas = await domToCanvas(element, {
    width,
    height,
    scale: RASTER_SCALE,
    backgroundColor: '#ffffff',
    timeout: 15000,
  });
  const context = canvas.getContext('2d');
  if (context) {
    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const gray = new Uint8Array(canvas.width * canvas.height);
    let isGray = true;
    for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
      const r = rgba[i] ?? 255, g = rgba[i + 1] ?? 255, b = rgba[i + 2] ?? 255;
      if (Math.max(r, g, b) - Math.min(r, g, b) > GREY_TOLERANCE) {
        isGray = false;
        break;
      }
      gray[j] = (r * 299 + g * 587 + b * 114) / 1000;
    }
    if (isGray) return { kind: 'gray', bytes: zlibSync(gray, { level: 6 }), width: canvas.width, height: canvas.height };
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
  if (!blob) throw new EngineError('CONVERSION_FAILED', 'Could not draw a page of this document.');
  return { kind: 'jpeg', bytes: new Uint8Array(await blob.arrayBuffer()) };
}

async function drawPageImage(pdf: PDFDocument, page: PDFPage, image: PageImage, widthPt: number, heightPt: number): Promise<void> {
  if (image.kind === 'jpeg') {
    const jpg = await pdf.embedJpg(image.bytes);
    page.drawImage(jpg, { x: 0, y: 0, width: widthPt, height: heightPt });
    return;
  }
  const stream = pdf.context.stream(image.bytes, {
    Type: 'XObject',
    Subtype: 'Image',
    Width: image.width,
    Height: image.height,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 8,
    Filter: 'FlateDecode',
  });
  const name = page.node.newXObject('Image', pdf.context.register(stream));
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(widthPt, 0, 0, heightPt, 0, 0),
    drawObject(name),
    popGraphicsState()
  );
}

export async function pagesToPdf(
  pages: LaidOutPage[],
  onProgress: (fraction: number) => void,
  signal?: AbortSignal
): Promise<Uint8Array> {
  if (pages.length === 0) throw new EngineError('CONVERSION_FAILED', 'This document has no pages.');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  for (const [index, laidOut] of pages.entries()) {
    if (signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
    const rect = laidOut.element.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    const words = collectWords(laidOut);
    const image = await rasterize(laidOut.element, width, height);

    const pageWidthPt = width * PT_PER_PX;
    const pageHeightPt = height * PT_PER_PX;
    const page = pdf.addPage([pageWidthPt, pageHeightPt]);
    await drawPageImage(pdf, page, image, pageWidthPt, pageHeightPt);
    const fontKey = page.node.newFontDictionary(font.name, font.ref);
    drawInvisibleText(page, font, fontKey, words, pageHeightPt);
    onProgress((index + 1) / pages.length);
  }
  return pdf.save();
}

/** An off-screen, laid-out container to render a document into. Remove it when done. */
export function createRenderHost(): HTMLElement {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  // Off-screen but still laid out, so sizes and text positions are real.
  host.style.cssText = 'position:absolute;left:-100000px;top:0;background:#fff;color:#000;pointer-events:none;';
  document.body.append(host);
  return host;
}

export function waitForImages(root: HTMLElement): Promise<void> {
  const pending = [...root.querySelectorAll('img')]
    .filter((img) => !img.complete)
    .map((img) => new Promise<void>((resolve) => {
      img.addEventListener('load', () => resolve(), { once: true });
      img.addEventListener('error', () => resolve(), { once: true });
    }));
  return Promise.all(pending).then(() => undefined);
}
