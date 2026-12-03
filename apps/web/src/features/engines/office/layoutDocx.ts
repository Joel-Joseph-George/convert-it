import type { LaidOutPage } from './pagesToPdf';
import { waitForImages } from './pagesToPdf';

/** Word stores bullets as private-use Symbol/Wingdings glyphs that browsers draw as boxes. */
const PRIVATE_USE = /[-]/g;

function fixSymbolBullets(root: HTMLElement): void {
  for (const style of root.querySelectorAll('style')) {
    style.textContent = (style.textContent ?? '')
      .replace(/font-family:\s*"?(Symbol|Wingdings[^;"]*)"?\s*;/gi, 'font-family: inherit;')
      .replace(PRIVATE_USE, '•');
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue && /[\uf000-\uf0ff]/.test(node.nodeValue)) {
      node.nodeValue = node.nodeValue.replace(PRIVATE_USE, '•');
    }
  }
}

function px(value: string): number {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Where a page may end inside a section that runs past one page: the bottom of
 * any line of text, table row or image, so a cut never goes through text.
 */
function breakPoints(section: HTMLElement): number[] {
  const top = section.getBoundingClientRect().top;
  const points = new Set<number>();
  for (const el of section.querySelectorAll<HTMLElement>('p, li, tr, img, h1, h2, h3, h4, h5, h6')) {
    for (const rect of el.getClientRects()) points.add(Math.round(rect.bottom - top));
  }
  // Line bottoms inside long paragraphs, so a paragraph can continue on the next page.
  const range = document.createRange();
  for (const p of section.querySelectorAll<HTMLElement>('p')) {
    if (p.getBoundingClientRect().height < 200) continue;
    range.selectNodeContents(p);
    for (const rect of range.getClientRects()) points.add(Math.round(rect.bottom - top));
  }
  range.detach();
  return [...points].sort((a, b) => a - b);
}

/** Cut a too-long section into page-sized pieces, each a clipped copy of it. */
function sliceSection(section: HTMLElement, pageHeight: number): LaidOutPage[] {
  const style = getComputedStyle(section);
  const padTop = px(style.paddingTop);
  const padBottom = px(style.paddingBottom);
  const width = section.getBoundingClientRect().width;
  const total = section.getBoundingClientRect().height;
  const points = breakPoints(section);
  const pages: LaidOutPage[] = [];

  /** A window onto the section: its rows [from, from + height), drawn at `at` on the page. */
  const view = (from: number, height: number, at: number): HTMLElement => {
    const clip = document.createElement('div');
    clip.style.cssText = `position:absolute;left:0;top:${at}px;width:${width}px;height:${height}px;overflow:hidden;`;
    const copy = section.cloneNode(true) as HTMLElement;
    copy.style.position = 'absolute';
    copy.style.left = '0';
    copy.style.top = `${-from}px`;
    copy.style.margin = '0';
    clip.append(copy);
    return clip;
  };

  // The header sits in the top margin and the footer in the bottom one; every page gets both.
  const bodyEnd = total - padBottom;
  let start = 0;
  while (start < bodyEnd - 1 && pages.length < 500) {
    const placeAt = pages.length === 0 ? 0 : padTop;
    const limit = start + (pageHeight - padBottom - placeAt);
    let end = bodyEnd;
    if (limit < bodyEnd) {
      const fit = points.filter((p) => p > start + (limit - start) * 0.5 && p <= limit);
      end = fit[fit.length - 1] ?? limit;
    }

    const page = document.createElement('div');
    page.style.cssText = `position:relative;width:${width}px;height:${pageHeight}px;overflow:hidden;background:#fff;`;
    const body = view(start, end - start, placeAt);
    if (pages.length > 0) page.append(view(0, padTop, 0));
    page.append(body, view(bodyEnd, padBottom, pageHeight - padBottom));
    pages.push({ element: page, textArea: body });
    start = end;
  }
  return pages;
}

export async function layoutDocx(data: ArrayBuffer, host: HTMLElement): Promise<LaidOutPage[]> {
  const { renderAsync } = await import('docx-preview');
  const styles = document.createElement('div');
  const body = document.createElement('div');
  host.append(styles, body);
  await renderAsync(data, body, styles, {
    inWrapper: false,
    breakPages: true,
    ignoreWidth: false,
    ignoreHeight: false,
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true,
    useBase64URL: true,
    experimental: true,
  });
  fixSymbolBullets(host);
  await waitForImages(body);
  await document.fonts.ready;

  const sections = [...body.querySelectorAll<HTMLElement>('section.docx')];
  const pages: LaidOutPage[] = [];
  for (const section of sections) {
    section.style.margin = '0';
    section.style.boxShadow = 'none';
    const style = getComputedStyle(section);
    const pageHeight = px(style.minHeight) || px(section.style.height);
    const top = section.getBoundingClientRect().top;
    const body = [...section.children].filter((el) => el.tagName !== 'HEADER' && el.tagName !== 'FOOTER');
    const contentBottom = body.length
      ? Math.max(...body.map((el) => el.getBoundingClientRect().bottom)) - top
      : 0;
    // Fallback fonts run a little larger than Word's, so a page that fits in Word can
    // overflow by a line. Let that spill into the bottom margin instead of starting a page.
    const fits = contentBottom <= pageHeight - px(style.paddingBottom) * 0.5 + 1;
    if (!pageHeight || fits) {
      if (pageHeight) {
        section.style.height = `${pageHeight}px`;
        section.style.overflow = 'hidden';
      }
      pages.push({ element: section });
      continue;
    }
    for (const page of sliceSection(section, pageHeight)) {
      section.before(page.element);
      pages.push(page);
    }
    section.remove();
  }
  return pages;
}
