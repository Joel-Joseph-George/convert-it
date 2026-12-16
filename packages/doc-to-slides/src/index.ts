import { outlineFromHtml, type OutlineOptions, type SlideOutline } from './outline';

export { outlineFromHtml, htmlToBlocks, shortTitle, toBullet } from './outline';
export type { OutlineOptions, Slide, SlideImage, SlideOutline, SlideTable } from './outline';
export { rankSentences, splitSentences, buildIdf, contentWords } from './textrank';

/**
 * Reads a .docx file and returns a slide outline: one slide per section, the
 * key points picked by TextRank, and the other sentences kept as suggestions.
 * Runs in the browser (it needs DOMParser); nothing is uploaded.
 */
export async function docxToSlides(file: ArrayBuffer, options: OutlineOptions = {}): Promise<SlideOutline> {
  const mammoth = await import('mammoth');
  const convert = (mammoth.default ?? mammoth).convertToHtml;
  // The browser build of mammoth reads an ArrayBuffer; the Node build wants a Buffer.
  const NodeBuffer = (globalThis as { Buffer?: { from(b: ArrayBuffer): unknown } }).Buffer;
  const input = NodeBuffer ? { buffer: NodeBuffer.from(file) } : { arrayBuffer: file };
  const { value: html } = await convert(input as { arrayBuffer: ArrayBuffer }, {
    // Word's Title and Subtitle styles become the cover slide.
    // By style name (Word) or style id (files made by other tools).
    styleMap: [
      "p[style-name='Title'] => h1.doc-title:fresh",
      "p[style-name='Subtitle'] => p.doc-subtitle:fresh",
      'p.Title => h1.doc-title:fresh',
      'p.Subtitle => p.doc-subtitle:fresh',
    ],
  });
  return outlineFromHtml(html, options);
}
