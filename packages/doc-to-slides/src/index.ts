import { outlineFromHtml, type OutlineOptions, type SlideOutline } from './outline.js';
import { toDeck } from './deck.js';
import { buildPptx, type PptxOptions } from './pptx.js';

export { outlineFromHtml, htmlToBlocks, promoteBoldHeadings, shortTitle, toBullet } from './outline.js';
export type { OutlineOptions, Slide, SlideImage, SlideOutline, SlideTable } from './outline.js';
export { rankSentences, splitSentences, buildIdf, contentWords } from './textrank.js';
export { agendaColumns, agendaItems, bulletFontSize, newSlide, slideMedia, THEMES, themeById, toDeck } from './deck.js';
export type { Deck, EditSlide, Theme, ThemeId } from './deck.js';
export { buildPptx, PPTX_TYPE } from './pptx.js';
export type { PptxOptions } from './pptx.js';
export { imageSize } from './imageSize.js';

/** A Word file as bytes: an ArrayBuffer, a Uint8Array or a Node Buffer. */
export type DocxInput = ArrayBuffer | Uint8Array;

function toArrayBuffer(input: DocxInput): ArrayBuffer {
  // isView, not instanceof: an ArrayBuffer from another realm (an iframe, jsdom) fails instanceof.
  if (!ArrayBuffer.isView(input)) return input;
  return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
}

/** Outside a browser there is no DOMParser: use linkedom's. */
async function ensureDomParser(): Promise<void> {
  if (typeof globalThis.DOMParser !== 'undefined') return;
  const { DOMParser } = await import('linkedom');
  (globalThis as { DOMParser?: unknown }).DOMParser = DOMParser;
}

/**
 * Reads a .docx file and returns a slide outline: one slide per section, the
 * key points picked by TextRank, and the other sentences kept as suggestions.
 * Works in the browser and in Node; nothing is sent anywhere.
 */
export async function docxToSlides(input: DocxInput, options: OutlineOptions = {}): Promise<SlideOutline> {
  const file = toArrayBuffer(input);
  await ensureDomParser();
  const mammoth = await import('mammoth');
  const convert = (mammoth.default ?? mammoth).convertToHtml;
  // The browser build of mammoth reads an ArrayBuffer; the Node build wants a Buffer.
  const NodeBuffer = (globalThis as { Buffer?: { from(b: ArrayBuffer): unknown } }).Buffer;
  const source = NodeBuffer ? { buffer: NodeBuffer.from(file) } : { arrayBuffer: file };
  const { value: html } = await convert(source as { arrayBuffer: ArrayBuffer }, {
    // Word's Title and Subtitle styles become the cover slide.
    // By style name (Word) or style id (files made by other tools).
    styleMap: [
      "p[style-name='Title'] => h1.doc-title:fresh",
      "p[style-name='Subtitle'] => p.doc-subtitle:fresh",
      // A table of contents, captions' lists and reference lists aren't slide material.
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `p[style-name='toc ${n}'] => !`),
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `p[style-name='TOC ${n}'] => !`),
      "p[style-name='TOC Heading'] => !",
      "p[style-name='table of figures'] => !",
      "p[style-name='Bibliography'] => !",
      'p.Title => h1.doc-title:fresh',
      'p.Subtitle => p.doc-subtitle:fresh',
    ],
  });
  return outlineFromHtml(html, options);
}

export interface DocxToPptxOptions extends OutlineOptions, PptxOptions {
  /** Add an agenda slide after the title. Default: when there are 4 or more slides. */
  agenda?: boolean;
}

/**
 * Word in, PowerPoint out, in one call: the outline from docxToSlides written
 * as a .pptx with buildPptx. Returns the file's bytes.
 *
 *   const pptx = await docxToPptx(await readFile('report.docx'), { theme: 'dark' });
 */
export async function docxToPptx(input: DocxInput, options: DocxToPptxOptions = {}): Promise<Uint8Array<ArrayBuffer>> {
  const deck = toDeck(await docxToSlides(input, options));
  if (options.agenda !== undefined) deck.agenda = options.agenda;
  return buildPptx(deck, options);
}
