import type { BrowserEngine } from '../types';

/** Engine loaders for this group, keyed by engine id. Each loads on first use. */
export const LOADERS: Record<string, () => Promise<BrowserEngine>> = {
  epub: () => import('../ebook/engines').then((m) => m.epubEngine),
  'markdown-epub': () => import('../ebook/engines').then((m) => m.markdownEpubEngine),
  'docx-text': () => import('../docxText').then((m) => m.docxTextEngine),
};
