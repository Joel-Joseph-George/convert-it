import type { FractionRect } from '../pdfGeometry';

/**
 * Text search for the PDF Viewer: the text of each page is joined from pdf.js
 * text items, matched case-insensitively with any run of spaces or line
 * breaks treated as one space, and each match is mapped back to boxes on the
 * page for highlighting.
 */

/** The parts of a pdf.js text item the search needs. */
export interface SearchItem {
  str: string;
  /** Text matrix [a, b, c, d, e, f] in PDF units. */
  transform: number[];
  /** Advance width of the whole string, in PDF units. */
  width: number;
  hasEOL?: boolean;
}

export interface PageText {
  /** Lower-cased text with whitespace runs collapsed to one space. */
  text: string;
  /** For each character of `text`: the item it came from (-1 for an inserted space) and its offset in that item. */
  item: Int32Array;
  offset: Int32Array;
  items: SearchItem[];
}

export interface Match {
  /** 0-based page index. */
  page: number;
  start: number;
  end: number;
}

/** Most matches kept, so searching a common letter in a huge PDF stays quick. */
export const MAX_MATCHES = 5000;

/** Lower-case and collapse whitespace, so "Hello   World" matches "hello world". */
export function normaliseQuery(query: string): string {
  return query.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function indexPageText(items: SearchItem[]): PageText {
  const chars: string[] = [];
  const item: number[] = [];
  const offset: number[] = [];
  const space = (from: number, at: number) => {
    if (chars.length > 0 && chars[chars.length - 1] !== ' ') {
      chars.push(' ');
      item.push(from);
      offset.push(at);
    }
  };
  items.forEach((it, i) => {
    const lower = it.str.toLowerCase();
    // Lower-casing can change the length (e.g. "İ"); keep offsets within the original string.
    const sameLength = lower.length === it.str.length;
    for (let k = 0; k < lower.length; k++) {
      const ch = lower[k] as string;
      if (/\s/.test(ch)) {
        space(i, sameLength ? k : 0);
        continue;
      }
      chars.push(ch);
      item.push(i);
      offset.push(sameLength ? k : 0);
    }
    if (it.hasEOL) space(-1, 0);
  });
  if (chars[chars.length - 1] === ' ') {
    chars.pop();
    item.pop();
    offset.pop();
  }
  return { text: chars.join(''), item: Int32Array.from(item), offset: Int32Array.from(offset), items };
}

/** Every match of `query` across the pages, in reading order, up to MAX_MATCHES. */
export function findMatches(pages: PageText[], query: string, max = MAX_MATCHES): Match[] {
  const q = normaliseQuery(query);
  if (!q) return [];
  const out: Match[] = [];
  pages.forEach((page, p) => {
    let at = page.text.indexOf(q);
    while (at !== -1 && out.length < max) {
      out.push({ page: p, start: at, end: at + q.length });
      at = page.text.indexOf(q, at + q.length);
    }
  });
  return out;
}

function multiply(m: number[], n: number[]): number[] {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = m;
  const [g = 1, h = 0, i = 0, j = 1, k = 0, l = 0] = n;
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
}

/**
 * Boxes covering a match, as fractions of the displayed page. `viewport` is
 * the page's viewport transform at scale 1 (pdf.js `viewport.transform`) and
 * `size` its width and height. A match spanning several items gets one box
 * per item; within an item, characters are assumed to be of equal width.
 */
export function matchBoxes(
  page: PageText,
  match: Match,
  viewport: number[],
  size: { width: number; height: number },
): FractionRect[] {
  const parts = new Map<number, { from: number; to: number }>();
  for (let c = match.start; c < match.end; c++) {
    const i = page.item[c] ?? -1;
    if (i < 0) continue;
    const at = page.offset[c] ?? 0;
    const part = parts.get(i);
    if (part) {
      part.from = Math.min(part.from, at);
      part.to = Math.max(part.to, at + 1);
    } else parts.set(i, { from: at, to: at + 1 });
  }
  const boxes: FractionRect[] = [];
  for (const [i, { from, to }] of parts) {
    const it = page.items[i];
    if (!it || it.str.length === 0) continue;
    const m = multiply(viewport, it.transform);
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = m;
    // Unit vector along the text, and the "up" vector (one font size long).
    const scale = Math.hypot(viewport[0] ?? 1, viewport[1] ?? 0);
    const len = Math.hypot(a, b) || 1;
    const ux = a / len;
    const uy = b / len;
    const width = it.width * scale;
    const s = (from / it.str.length) * width;
    const t = (to / it.str.length) * width;
    const x0 = e + ux * s;
    const y0 = f + uy * s;
    const x1 = e + ux * t;
    const y1 = f + uy * t;
    const xs = [x0, x1, x0 + c, x1 + c];
    const ys = [y0, y1, y0 + d, y1 + d];
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    const right = Math.max(...xs);
    const bottom = Math.max(...ys);
    boxes.push({
      x: left / size.width,
      y: top / size.height,
      w: (right - left) / size.width,
      h: (bottom - top) / size.height,
    });
  }
  return boxes;
}

/** A short piece of text around a match, for the results list. */
export function matchSnippet(page: PageText, match: Match, around = 30): string {
  const from = Math.max(0, match.start - around);
  const to = Math.min(page.text.length, match.end + around);
  return `${from > 0 ? '…' : ''}${page.text.slice(from, to)}${to < page.text.length ? '…' : ''}`;
}
