import { marked } from 'marked';
import { PDFDocument } from 'pdf-lib';
import { EngineError } from '../types';
import { createRenderHost, pagesToPdf, waitForImages, type LaidOutPage } from '../office/pagesToPdf';

/**
 * Markdown to PDF: the Markdown is turned into HTML, typeset on paper-sized
 * pages off screen, and saved with the shared page-to-PDF code (a sharp page
 * image with the words kept selectable on top). Fonts are the app's own
 * self-hosted ones; nothing is fetched from elsewhere.
 */

export type PaperSize = 'a4' | 'letter' | 'a5' | 'legal';
export type TypeFace = 'sans' | 'serif' | 'mono';

/** Page sizes in CSS pixels (96 per inch). */
const PAPER: Record<PaperSize, [number, number]> = {
  a4: [794, 1123],
  letter: [816, 1056],
  a5: [559, 794],
  legal: [816, 1344],
};
/** Three-quarters of an inch on every side. */
const MARGIN = 72;

/** A margin in CSS pixels that leaves room for text on this paper. */
function cleanMargin(margin: number | undefined, paper: PaperSize): number {
  if (margin === undefined || !Number.isFinite(margin)) return MARGIN;
  const [w] = PAPER[paper];
  return Math.min(Math.max(0, margin), Math.floor(w / 4));
}

const DROP_TAGS =
  'script, style, iframe, frame, frameset, object, embed, applet, portal, link, meta, base, form, input, button, textarea, select, noscript, template, svg, math, video, audio, source, track, picture';
/** Attributes that can load something from elsewhere or run code. */
const DROP_ATTRS = new Set(['style', 'srcset', 'background', 'poster', 'ping', 'lowsrc', 'dynsrc', 'data', 'codebase', 'formaction', 'action', 'srcdoc', 'manifest', 'longdesc', 'imagesrcset', 'cite', 'attributionsrc']);
const URL_ATTRS = new Set(['href', 'src', 'xlink:href']);

/**
 * Markdown to HTML that is safe to lay out on the page: no scripts, no event
 * handlers, and no images or other content loaded from the internet (a picture
 * from the web becomes its description, so nothing leaves the device).
 */
export function markdownToSafeHtml(markdown: string): string {
  const html = marked.parse(markdown, { async: false, gfm: true, breaks: false });
  // Task-list boxes are <input> elements, which the clean-up removes, so they become plain ☑ / ☐ characters.
  return sanitizeHtml(html.replace(/<input (checked="" )?disabled="" type="checkbox">/g, (_m, checked) => (checked ? '☑' : '☐')));
}

/** The same clean-up for HTML from elsewhere (e.g. an e-book's chapters). Embedded `data:` images are kept. */
export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  doc.querySelectorAll(DROP_TAGS).forEach((el) => el.remove());
  for (const el of doc.body.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      // Browsers ignore tabs and line breaks inside a URL scheme ("java\tscript:").
      // eslint-disable-next-line no-control-regex -- control characters are exactly what must go
      const scheme = value.replace(/[\u0000-\u0020]+/g, '');
      if (name.startsWith('on') || DROP_ATTRS.has(name)) el.removeAttribute(attr.name);
      else if (URL_ATTRS.has(name) && /^(javascript|vbscript|data):/.test(scheme) && !(name === 'src' && /^data:image\//.test(scheme))) {
        el.removeAttribute(attr.name);
      }
    }
  }
  for (const img of doc.body.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (/^data:image\//i.test(src)) continue;
    const alt = img.getAttribute('alt')?.trim();
    if (alt) img.replaceWith(doc.createTextNode(`[${alt}]`));
    else img.remove();
  }
  // Only pictures may load a source, and by now those are embedded data: images.
  for (const el of doc.body.querySelectorAll('[src]')) {
    if (el.tagName !== 'IMG') el.removeAttribute('src');
  }
  return doc.body.innerHTML;
}

function stylesFor(face: TypeFace): string {
  const body =
    face === 'serif'
      ? "'Caladea', 'Cambria', Georgia, 'Times New Roman', serif"
      : face === 'mono'
        ? "'JetBrains Mono', Menlo, Consolas, monospace"
        : "'Inter', 'Helvetica Neue', Arial, sans-serif";
  return `
.md-pdf { font-family: ${body}; font-size: 15px; line-height: 1.6; color: #1f1f1f; overflow-wrap: break-word; }
.md-pdf > :first-child { margin-top: 0; }
.md-pdf h1, .md-pdf h2, .md-pdf h3, .md-pdf h4, .md-pdf h5, .md-pdf h6 { line-height: 1.25; font-weight: 600; margin: 1.4em 0 0.5em; color: #111; }
.md-pdf h1 { font-size: 30px; padding-bottom: 0.25em; border-bottom: 1px solid #dedede; }
.md-pdf h2 { font-size: 23px; padding-bottom: 0.2em; border-bottom: 1px solid #ececec; }
.md-pdf h3 { font-size: 19px; }
.md-pdf h4 { font-size: 16px; }
.md-pdf h5, .md-pdf h6 { font-size: 15px; color: #444; }
.md-pdf p, .md-pdf ul, .md-pdf ol, .md-pdf blockquote, .md-pdf pre, .md-pdf table { margin: 0 0 0.9em; }
.md-pdf ul, .md-pdf ol { padding-left: 1.6em; }
.md-pdf li { margin: 0.2em 0; }
.md-pdf li > p { margin: 0.2em 0; }
.md-pdf li input[type=checkbox] { margin-right: 0.4em; }
.md-pdf a { color: #1f4f99; text-decoration: underline; }
.md-pdf strong { font-weight: 600; }
.md-pdf blockquote { padding: 0.1em 1em; color: #4a4a4a; border-left: 3px solid #d0d0d0; }
.md-pdf code { font-family: 'JetBrains Mono', Menlo, Consolas, monospace; font-size: 0.86em; background: #f3f3f3; padding: 0.1em 0.3em; border-radius: 3px; }
.md-pdf pre { background: #f6f6f6; border: 1px solid #e4e4e4; border-radius: 4px; padding: 10px 12px; white-space: pre-wrap; line-height: 1.45; }
.md-pdf pre code { background: none; padding: 0; font-size: 12.5px; }
.md-pdf table { border-collapse: collapse; width: 100%; font-size: 13.5px; }
.md-pdf th, .md-pdf td { border: 1px solid #d6d6d6; padding: 5px 8px; text-align: left; vertical-align: top; }
.md-pdf th { background: #f3f3f3; font-weight: 600; }
.md-pdf hr { border: 0; border-top: 1px solid #d6d6d6; margin: 1.5em 0; }
.md-pdf img { max-width: 100%; height: auto; }
`;
}

/** Where a page may end: under a line of text, a table row, an image or a block. Never right under a heading. */
function breakPoints(article: HTMLElement): number[] {
  const top = article.getBoundingClientRect().top;
  const points = new Set<number>();
  const headings = new Set<number>();
  for (const el of article.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')) {
    headings.add(Math.round(el.getBoundingClientRect().bottom - top));
  }
  for (const el of article.querySelectorAll<HTMLElement>('p, li, tr, img, pre, blockquote, hr, table, ul, ol')) {
    points.add(Math.round(el.getBoundingClientRect().bottom - top));
  }
  // Every line inside text blocks, so a long paragraph or code block can continue on the next page.
  const range = document.createRange();
  for (const el of article.querySelectorAll<HTMLElement>('p, li, pre, td, th, blockquote')) {
    range.selectNodeContents(el);
    for (const rect of range.getClientRects()) {
      if (rect.height > 0) points.add(Math.round(rect.bottom - top));
    }
  }
  range.detach();
  return [...points].filter((p) => !headings.has(p)).sort((a, b) => a - b);
}

/** Lay the document out and cut it into paper-sized pages. */
export function layoutPages(article: HTMLElement, host: HTMLElement, paper: PaperSize, margin = MARGIN): LaidOutPage[] {
  const [pageWidth, pageHeight] = PAPER[paper];
  const contentWidth = pageWidth - margin * 2;
  const available = pageHeight - margin * 2;
  const total = Math.ceil(article.getBoundingClientRect().height);
  const points = breakPoints(article);
  const pages: LaidOutPage[] = [];
  let start = 0;
  while ((start < total - 1 || pages.length === 0) && pages.length < 500) {
    const limit = start + available;
    let end = total;
    if (limit < total) {
      const fit = points.filter((p) => p > start + available * 0.5 && p <= limit);
      end = fit[fit.length - 1] ?? limit;
    }
    const page = document.createElement('div');
    page.style.cssText = `position:relative;width:${pageWidth}px;height:${pageHeight}px;overflow:hidden;background:#fff;`;
    const clip = document.createElement('div');
    clip.style.cssText = `position:absolute;left:${margin}px;top:${margin}px;width:${contentWidth}px;height:${Math.max(1, end - start)}px;overflow:hidden;`;
    const copy = article.cloneNode(true) as HTMLElement;
    copy.style.position = 'absolute';
    copy.style.left = '0';
    copy.style.top = `${-start}px`;
    clip.append(copy);
    page.append(clip);
    host.append(page);
    pages.push({ element: page, textArea: clip });
    start = end;
  }
  return pages;
}

function titleOf(article: HTMLElement): string {
  return article.querySelector('h1')?.textContent?.trim() ?? '';
}

export async function markdownToPdf(
  markdown: string,
  options: { paper: PaperSize; face: TypeFace },
  onProgress: (fraction: number) => void = () => {},
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (!markdown.trim()) throw new EngineError('CONVERSION_FAILED', 'This Markdown file is empty.');
  return htmlToPdf(markdownToSafeHtml(markdown), options, onProgress, signal);
}

/**
 * Typeset clean HTML (from markdownToSafeHtml or sanitizeHtml) as PDF pages.
 * `title` sets the PDF title; by default it is the first heading.
 */
export async function htmlToPdf(
  safeHtml: string,
  options: { paper: PaperSize; face: TypeFace; title?: string; author?: string; margin?: number; extraCss?: string },
  onProgress: (fraction: number) => void = () => {},
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (options.face === 'serif') {
    const { loadOfficeFonts } = await import('../office/fonts');
    await loadOfficeFonts();
  }
  const host = createRenderHost();
  try {
    const style = document.createElement('style');
    style.textContent = stylesFor(options.face) + (options.extraCss ?? '');
    const [pageWidth] = PAPER[options.paper];
    const margin = cleanMargin(options.margin, options.paper);
    const article = document.createElement('article');
    article.className = 'md-pdf';
    article.style.cssText = `width:${pageWidth - margin * 2}px;position:relative;`;
    article.innerHTML = safeHtml;
    host.append(style, article);
    await waitForImages(article);
    await document.fonts.ready;
    const pages = layoutPages(article, host, options.paper, margin);
    article.remove();
    onProgress(0.1);
    const bytes = await pagesToPdf(pages, (f) => onProgress(0.1 + f * 0.85), signal);
    const title = options.title?.trim() || titleOf(article);
    if (!title && !options.author) return bytes;
    const doc = await PDFDocument.load(bytes);
    if (title) doc.setTitle(title);
    if (options.author) doc.setAuthor(options.author);
    return await doc.save();
  } finally {
    host.remove();
  }
}
