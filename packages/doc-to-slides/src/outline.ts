import { buildIdf, contentWords, rankSentences, similarity, splitSentences, type RankInput } from './textrank.js';

export interface SlideImage {
  /** A data URL (mammoth inlines the document's pictures). */
  src: string;
  alt: string;
}

export interface SlideTable {
  /** Rows of cell text; the first row is treated as the header. */
  rows: string[][];
}

export interface Slide {
  id: string;
  title: string;
  /**
   * The document section the slide comes from. Same as the title, except for
   * slides a long section was split into (its sub-headings, or "continued").
   */
  section: string;
  /** The picked key points, in the order they appear in the document. */
  bullets: string[];
  /** Every other sentence of the section, best first: swap these in when a pick is wrong. */
  suggestions: string[];
  images: SlideImage[];
  tables: SlideTable[];
  /** The section's full text, for the speaker notes. */
  notes: string;
}

export interface SlideOutline {
  title: string;
  /** From the document's Subtitle style, if it has one. */
  subtitle: string;
  slides: Slide[];
}

export interface OutlineOptions {
  /** Key points per slide. Default 4. */
  bulletsPerSlide?: number;
  /** Bullets longer than this are shortened (the full sentence stays in the notes). Default 28. */
  maxBulletWords?: number;
  /** Used for the deck title when the document has none. */
  fallbackTitle?: string;
  /** Without headings, a new slide starts after about this many sentences. Default 4. */
  sentencesPerChunk?: number;
  /** For sentence splitting. Default 'en'. */
  locale?: string;
}

interface Block {
  kind: 'title' | 'subtitle' | 'heading' | 'para' | 'item' | 'image' | 'table';
  level?: number;
  text?: string;
  /** A paragraph that is all bold and short: a heading typed by hand. */
  bold?: boolean;
  image?: SlideImage;
  table?: SlideTable;
}

interface Section {
  title: string;
  /** See Slide.section. */
  section: string;
  blocks: Block[];
  /** The document has no headings here: the title is picked from the text. */
  generatedTitle?: boolean;
}

/** Two picks more alike than this say the same thing; the weaker one becomes a suggestion. */
const DUPLICATE_SIMILARITY = 0.35;
/**
 * Two sentences repeat each other when they are alike overall, or when most of
 * the shorter one's words are in the longer one ("Keep your calendar status up
 * to date" against a longer sentence about updating the calendar status).
 */
function isRepeat(a: string, b: string, idf: Map<string, number>): boolean {
  if (similarity(a, b, idf) > DUPLICATE_SIMILARITY) return true;
  const wa = new Set(contentWords(a));
  const wb = new Set(contentWords(b));
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared >= 2 && shared / Math.min(wa.size, wb.size) >= 0.5;
}

/** A sentence this short can stand as a slide title. */
const TITLE_MAX_WORDS = 9;

/** A section with more sentences than this is split at its sub-headings, if it has any. */
const SPLIT_AT_SUBHEADINGS = 12;
/** A part with more sentences than this is split again, at paragraph breaks ("continued"), */
const LONG_PART = 18;
/** ...into parts of about this many sentences, */
const PART_SENTENCES = 14;
/** ...but never more parts than this: the parts grow instead. */
const MAX_PARTS = 6;
/** A document without headings becomes at most this many slides. */
const MAX_GENERATED_SLIDES = 20;
/** Past this many slides, sections are no longer split at their sub-headings. */
const MANY_SLIDES = 40;
/** Text before the first heading this short is the author line, not a slide. */
const BYLINE_WORDS = 25;
/** Sentences ranked per slide; ranking compares every pair, so huge parts keep the rest unranked. */
const MAX_RANKED = 400;

const MAX_TABLE_ROWS = 8;
const MAX_TABLE_COLS = 6;

/** "1.2", "3." or "IV." before a heading's words. */
const HEADING_NUMBER = /^(?:\d+(?:\.\d+)*\.?|[IVX]+\.)\s+(?=\p{L})/u;
/** A line of a hand-made table of contents: dot leaders, then a page number. */
const LEADER_LINE = /(?:\.{4,}|…{2,}|…\.|\t)\s*[\divxlc]*\s*$/i;
/** Sections that don't belong on slides. */
const SKIP_SECTION = /^(?:table of contents|contents|list of (?:tables?|figures|abbreviations|acronyms|symbols)|abbreviations|references|reference list|bibliography|works cited|literature cited)$/i;
const BOLD_HEADING_WORDS = 14;
/** Pictures inside the file, in formats browsers and PowerPoint both show (not Word's EMF/WMF drawings). */
const PICTURE_SRC = /^data:image\/(?:png|jpe?g|gif|bmp|webp);base64,/i;

/** Flattens the HTML mammoth produces into headings, paragraphs, list items, pictures and tables. */
export function htmlToBlocks(html: string): Block[] {
  const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${html.replace(/<br\s*\/?>/gi, ' ')}</body></html>`, 'text/html');
  const blocks: Block[] = [];
  const text = (el: Element): string => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

  const imagesIn = (el: Element): void => {
    el.querySelectorAll('img').forEach((img) => {
      const src = img.getAttribute('src') ?? '';
      if (PICTURE_SRC.test(src)) blocks.push({ kind: 'image', image: { src, alt: img.getAttribute('alt') ?? '' } });
    });
  };

  const walk = (el: Element): void => {
    const tag = el.tagName.toLowerCase();
    if (el.classList.contains('doc-title') || el.classList.contains('doc-subtitle')) {
      const t = text(el);
      if (t) blocks.push({ kind: el.classList.contains('doc-title') ? 'title' : 'subtitle', text: t });
    } else if (/^h[1-6]$/.test(tag)) {
      const t = text(el).replace(HEADING_NUMBER, '');
      if (t) blocks.push({ kind: 'heading', level: Number(tag[1]), text: t });
      imagesIn(el);
    } else if (tag === 'p') {
      const t = text(el);
      if (t && !LEADER_LINE.test(t)) {
        // All of its text in bold, short, and not a sentence: a heading typed by hand.
        const strong = Array.from(el.querySelectorAll('strong')).map(text).join(' ').trim();
        const bold = strong === t && t.split(' ').length <= BOLD_HEADING_WORDS && !/[.,;:]$/.test(t);
        blocks.push(bold ? { kind: 'para', text: t, bold } : { kind: 'para', text: t });
      }
      imagesIn(el);
    } else if (tag === 'ul' || tag === 'ol') {
      for (const li of Array.from(el.children)) {
        if (li.tagName.toLowerCase() !== 'li') continue;
        // The item's own text, without its nested lists (those are walked next).
        const clone = li.cloneNode(true) as Element;
        clone.querySelectorAll('ul,ol').forEach((n) => n.remove());
        const t = text(clone);
        if (t) blocks.push({ kind: 'item', text: t });
        imagesIn(clone);
        Array.from(li.children).filter((c) => /^(ul|ol)$/i.test(c.tagName)).forEach(walk);
      }
    } else if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr'))
        .slice(0, MAX_TABLE_ROWS)
        .map((tr) => Array.from(tr.querySelectorAll('th,td')).slice(0, MAX_TABLE_COLS).map(text));
      if (rows.some((r) => r.some(Boolean))) blocks.push({ kind: 'table', table: { rows } });
    } else {
      Array.from(el.children).forEach(walk);
    }
  };

  Array.from(doc.body.children).forEach(walk);
  return blocks;
}

/**
 * A document typed without heading styles often marks its headings in bold.
 * When it has no real headings, those bold lines become headings, and one
 * that opens the document becomes its title (with a bold line under it as the
 * subtitle).
 */
export function promoteBoldHeadings(blocks: Block[]): Block[] {
  if (blocks.some((b) => b.kind === 'heading') || blocks.filter((b) => b.bold).length < 2) return blocks;
  const hasTitle = blocks.some((b) => b.kind === 'title');
  return blocks.map((b, i) => {
    if (!b.bold) return b;
    if (!hasTitle && i === 0) return { kind: 'title', text: b.text! };
    if (!hasTitle && i === 1 && blocks[0]!.bold && !blocks.some((x) => x.kind === 'subtitle')) return { kind: 'subtitle', text: b.text! };
    return { kind: 'heading', level: 1, text: b.text!.replace(HEADING_NUMBER, '') };
  });
}

/** Picks the heading level that starts a slide, and the deck title if the document has one. */
function splitPlan(blocks: Block[]): { deckTitle: string | null; splitLevel: number | null } {
  const counts = new Map<number, number>();
  for (const b of blocks) if (b.kind === 'heading') counts.set(b.level!, (counts.get(b.level!) ?? 0) + 1);
  const levels = [...counts.keys()].sort((a, b) => a - b);
  const styled = blocks.find((b) => b.kind === 'title')?.text ?? null;
  if (levels.length === 0) return { deckTitle: styled, splitLevel: null };
  const top = levels[0]!;
  if (styled) return { deckTitle: styled, splitLevel: top };
  // A lone heading at the top of an otherwise plain document is its title.
  const first = blocks.find((b) => b.kind === 'heading');
  if (levels.length === 1 && counts.get(top) === 1 && blocks[0] === first) return { deckTitle: first!.text!, splitLevel: null };
  // One top heading, first in the document, with smaller headings under it: it's the title.
  if (counts.get(top) === 1 && first?.level === top && levels.length > 1) {
    return { deckTitle: first.text!, splitLevel: levels[1]! };
  }
  return { deckTitle: null, splitLevel: top };
}

const TITLE_BREAKS = new Set(['to', 'with', 'for', 'because', 'so', 'which', 'that', 'when', 'while', 'by', 'than', 'of', 'in', 'on', 'as', 'and', 'but', 'after', 'before', 'since', 'until', 'if']);

/**
 * A short title from a long sentence: cut where a clause or phrase starts
 * ("Planting trees is cheaper | than…"), else after a few words with "…".
 */
export function shortTitle(sentence: string, words = 7): string {
  const w = sentence.replace(/[.!?:;,]+$/, '').split(/\s+/);
  if (w.length <= words + 2) return w.join(' ');
  for (let i = 4; i <= 10 && i < w.length; i++) {
    if (TITLE_BREAKS.has(w[i]!.toLowerCase()) || /[,;:]$/.test(w[i - 1]!)) return w.slice(0, i).join(' ').replace(/[,;:]$/, '');
  }
  return `${w.slice(0, words).join(' ')}…`;
}

function sentenceCount(blocks: Block[], locale: string): number {
  return blocks.reduce((n, b) => n + (b.kind === 'para' ? splitSentences(b.text!, locale).length : b.kind === 'item' ? 1 : 0), 0);
}

/** Splits a long part at paragraph breaks into "Title (continued)" slides of similar size. */
function splitParagraphs(part: Section, locale: string): Section[] {
  const total = sentenceCount(part.blocks, locale);
  if (total <= LONG_PART) return [part];
  const count = Math.min(MAX_PARTS, Math.max(2, Math.round(total / PART_SENTENCES)));
  const size = Math.ceil(total / count);
  const parts: Section[] = [];
  let current: Section | null = null;
  let n = 0;
  for (const b of part.blocks) {
    if (!current || (n >= size && b.kind === 'para')) {
      current = { title: parts.length ? `${part.title} (continued)` : part.title, section: part.section, blocks: [] };
      parts.push(current);
      n = 0;
    }
    current.blocks.push(b);
    if (b.kind === 'para') n += splitSentences(b.text!, locale).length;
    else if (b.kind === 'item') n += 1;
  }
  return parts;
}

/**
 * Splits a long section over several slides: at its sub-headings when it has
 * them, then any part that is still long at paragraph breaks.
 */
/** A short run of text above the first heading, like "Author: … Date: …". */
function isByline(s: Section): boolean {
  const words = s.blocks.reduce((n, b) => n + (b.text ? b.text.split(' ').length : 0), 0);
  // Sentences end in a full stop; "Author: … Date: …" lines don't.
  return words <= BYLINE_WORDS && s.blocks.every((b) => (b.kind === 'para' || b.kind === 'item') && !/[.!?]$/.test(b.text!));
}

function splitLong(section: Section, locale: string, subheadings = true): Section[] {
  if (sentenceCount(section.blocks, locale) <= SPLIT_AT_SUBHEADINGS) return [section];
  let parts: Section[] = [section];
  if (subheadings && section.blocks.some((b) => b.kind === 'heading')) {
    let current: Section = { title: section.title, section: section.title, blocks: [] };
    parts = [current];
    for (const b of section.blocks) {
      if (b.kind === 'heading') {
        current = { title: b.text!, section: section.title, blocks: [] };
        parts.push(current);
      } else current.blocks.push(b);
    }
  }
  parts = parts.flatMap((p) => splitParagraphs(p, locale));
  // A part with only a picture or table joins the one before it.
  const merged: Section[] = [];
  for (const part of parts) {
    const prev = merged[merged.length - 1];
    if (prev && !part.blocks.some((b) => b.text) && part.blocks.length) prev.blocks.push(...part.blocks);
    else if (part.blocks.length) merged.push(part);
  }
  return merged.length ? merged : [section];
}

function toSections(blocks: Block[], splitLevel: number | null, deckTitle: string | null, perChunk: number, locale: string, subheadings = true): Section[] {
  const body = blocks.filter((b) => b.kind !== 'title' && b.kind !== 'subtitle');
  const sections: Section[] = [];
  let current: Section | null = null;

  if (splitLevel !== null) {
    for (const b of body) {
      if (b.kind === 'heading' && b.level! <= splitLevel) {
        // The deck title's own heading: text under it (before the first section) is the introduction.
        const title = b.level! < splitLevel && b.text === deckTitle ? 'Introduction' : b.text!;
        current = { title, section: title, blocks: [] };
        sections.push(current);
        continue;
      }
      if (!current) {
        // Text above the first section; "Overview" if the document has its own Introduction.
        const name = body.some((x) => x.kind === 'heading' && /^introduction$/i.test(x.text!)) ? 'Overview' : 'Introduction';
        current = { title: name, section: name, blocks: [] };
        sections.push(current);
      }
      current.blocks.push(b);
    }
    return sections
      .filter((s) => (s.blocks.length > 0 || sections.length === 1) && !SKIP_SECTION.test(s.title))
      .filter((s, i) => !(i === 0 && sections[0] === s && body[0]?.kind !== 'heading' && deckTitle && isByline(s)))
      .flatMap((s) => splitLong(s, locale, subheadings));
  }

  // No headings: start a new slide every few sentences, at a paragraph break.
  const plain = body.filter((b) => !(b.kind === 'heading' && b.text === deckTitle));
  const size = Math.max(perChunk, Math.ceil(sentenceCount(plain, locale) / MAX_GENERATED_SLIDES));
  let count = 0;
  for (const b of plain) {
    if (!current || (count >= size && b.kind === 'para')) {
      current = { title: '', section: '', blocks: [], generatedTitle: true };
      sections.push(current);
      count = 0;
    }
    current.blocks.push(b);
    if (b.text) count += splitSentences(b.text, locale).length;
  }
  return sections;
}

const FILLER =
  /^(it is (important|worth|useful) (to note|noting|to remember|remembering) that|it should be noted that|please note that|note that|keep in mind that|as (mentioned|noted|discussed|described) (above|earlier|before|previously),?|in this (section|document|chapter),? we)\s*/i;

const LEADING_CONNECTORS =
  /^(however|additionally|in addition|furthermore|moreover|also|therefore|thus|as a result|for example|for instance|in fact|finally|first(ly)?|second(ly)?|third(ly)?|overall|in summary|in conclusion|note that)\s*,\s*/i;

/** Makes a sentence read like a bullet: no leading "However,", no full stop, not too long. */
export function toBullet(sentence: string, maxWords: number): string {
  let s = sentence
    .trim()
    .replace(FILLER, '')
    .replace(LEADING_CONNECTORS, '')
    .replace(/\bin order to\b/gi, 'to')
    // Asides in brackets that only give examples or references.
    .replace(/\s*\((?:e\.g\.|i\.e\.|for example|for instance|see|such as|including)[^()]*\)/gi, '')
    .replace(/\s+([,.;:])/g, '$1');
  s = s.charAt(0).toUpperCase() + s.slice(1);
  s = s.replace(/[.;:]+$/, '');
  const words = s.split(/\s+/);
  if (words.length <= maxWords) return s;
  // Prefer cutting at a clause break inside the limit.
  const head = words.slice(0, maxWords).join(' ');
  const cut = Math.max(head.lastIndexOf('; '), head.lastIndexOf(': '), head.lastIndexOf(' – '), head.lastIndexOf(' — '));
  if (cut > head.length * 0.5) return head.slice(0, cut);
  const comma = head.lastIndexOf(', ');
  if (comma > head.length * 0.6) return head.slice(0, comma);
  return `${head.replace(/[,;:]$/, '')}…`;
}

/**
 * Builds the slide outline from mammoth's HTML: one slide per section, with
 * the key points picked by TextRank and every other sentence kept as a
 * suggestion.
 */
export function outlineFromHtml(html: string, options: OutlineOptions = {}): SlideOutline {
  const k = options.bulletsPerSlide ?? 4;
  const maxWords = options.maxBulletWords ?? 28;
  const locale = options.locale ?? 'en';
  const blocks = promoteBoldHeadings(htmlToBlocks(html));
  const { deckTitle, splitLevel } = splitPlan(blocks);
  const perChunk = options.sentencesPerChunk ?? 4;
  let sections = toSections(blocks, splitLevel, deckTitle, perChunk, locale);
  // A long document (a thesis, a book) gets a slide per chapter instead of per sub-heading.
  if (sections.length > MANY_SLIDES) sections = toSections(blocks, splitLevel, deckTitle, perChunk, locale, false);

  // Sentences per section, with boosts, and the document-wide IDF.
  // A sentence repeated word for word (boilerplate, a pasted paragraph) is used once.
  const used = new Set<string>();
  const fresh = (text: string): boolean => {
    const key = text.toLowerCase().replace(/\W+/g, ' ').trim();
    if (used.has(key)) return false;
    used.add(key);
    return true;
  };
  const perSection: RankInput[][] = sections.map((s) => {
    const items: RankInput[] = [];
    let firstPara = true;
    for (const b of s.blocks) {
      if (b.kind === 'item') {
        if (fresh(b.text!)) items.push({ text: b.text!, boost: 0.25 });
      }
      else if (b.kind === 'para' || b.kind === 'heading') {
        splitSentences(b.text!, locale).forEach((sentence, i) => {
          if (!fresh(sentence)) return;
          // A paragraph's opening sentence often states its point; a section's, even more so.
          const boost = i > 0 ? 0 : firstPara ? 0.3 : b.kind === 'heading' ? 0.15 : 0.12;
          items.push({ text: sentence, boost });
        });
        if (b.kind === 'para') firstPara = false;
      }
    }
    return items;
  });
  const idf = buildIdf(perSection.flat().map((it) => contentWords(it.text)));

  const slides: Slide[] = sections.map((s, si) => {
    const items = perSection[si]!;
    const scores = rankSentences(items.slice(0, MAX_RANKED), idf);
    const order = scores.map((_, i) => i).sort((a, b) => scores[b]! - scores[a]!);
    for (let i = MAX_RANKED; i < items.length; i++) order.push(i);

    // Without a heading, title the slide with a short sentence that states its
    // point: the opening one if it is short, else the best short one.
    let title = s.title;
    let titleIndex = -1;
    if (s.generatedTitle) {
      const short = (i: number): boolean => items[i]!.text.split(/\s+/).length <= TITLE_MAX_WORDS && contentWords(items[i]!.text).length >= 2;
      titleIndex = items.length && short(0) ? 0 : order.find(short) ?? -1;
      title = titleIndex >= 0 ? toBullet(items[titleIndex]!.text, TITLE_MAX_WORDS) : items[0] ? shortTitle(items[0].text) : 'Pictures';
    }

    // Best first, skipping picks that repeat one already taken.
    const picked: number[] = [];
    const rest: number[] = [];
    for (const i of order) {
      if (i === titleIndex) continue;
      const repeats = picked.some((j) => isRepeat(items[i]!.text, items[j]!.text, idf));
      if (picked.length < k && !repeats) picked.push(i);
      else rest.push(i);
    }
    const seen = new Set<string>([title.toLowerCase()]);
    const bullets: string[] = [];
    for (const i of picked.sort((a, b) => a - b)) {
      const b = toBullet(items[i]!.text, maxWords);
      if (!seen.has(b.toLowerCase())) bullets.push(b);
      seen.add(b.toLowerCase());
    }
    const suggestions: string[] = [];
    for (const i of rest) {
      const b = toBullet(items[i]!.text, maxWords);
      if (!seen.has(b.toLowerCase()) && contentWords(b).length >= 2) suggestions.push(b);
      seen.add(b.toLowerCase());
    }
    const notes = s.blocks
      .filter((b) => b.text)
      .map((b) => (b.kind === 'item' ? `• ${b.text}` : b.text))
      .join('\n');
    return {
      id: `s${si + 1}`,
      title,
      section: s.generatedTitle ? title : s.section,
      bullets,
      suggestions,
      images: s.blocks.filter((b) => b.kind === 'image').map((b) => b.image!),
      tables: s.blocks.filter((b) => b.kind === 'table').map((b) => b.table!),
      notes,
    };
  });

  // Drop slides left with nothing on them (their text was all repeats).
  const kept = slides.filter((s) => s.bullets.length || s.suggestions.length || s.images.length || s.tables.length);
  kept.forEach((s, i) => (s.id = `s${i + 1}`));
  const subtitle = blocks.find((b) => b.kind === 'subtitle')?.text ?? '';
  return { title: deckTitle ?? options.fallbackTitle ?? kept[0]?.title ?? 'Presentation', subtitle, slides: kept };
}
