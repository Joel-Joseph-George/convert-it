import { readFile } from 'node:fs/promises';
import { DOMParser } from 'linkedom';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { docxToPptx, docxToSlides, imageSize, outlineFromHtml, toDeck } from '../src/index.js';

// Node has no DOMParser. docxToSlides brings in linkedom's itself; outlineFromHtml needs one set.
beforeAll(() => {
  (globalThis as { DOMParser?: unknown }).DOMParser ??= DOMParser;
});

const fixture = (name: string): Promise<Buffer> => readFile(new URL(`./fixtures/${name}`, import.meta.url));

const sentences = (n: number, topic: string): string =>
  Array.from({ length: n }, (_, i) => `The ${topic} rule ${i + 1} explains how ${topic} case ${i + 1} is handled.`).join(' ');

/** A 1 × 1 PNG, then the same header claiming 160 × 100. */
const PNG_160x100 = `data:image/png;base64,${Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 160, 0, 0, 0, 100, 8, 6, 0, 0, 0,
]).toString('base64')}`;

describe('outline from real Word files (Node, no browser)', () => {
  it('reads titles, sections, tables and pictures', async () => {
    const outline = await docxToSlides(await fixture('policy.docx'));
    expect(outline.title).toBe('Remote Work Policy');
    expect(outline.subtitle).toBe('How we work from home, starting January 2027');
    expect(outline.slides.map((s) => s.title)).toEqual([
      'Purpose',
      'Eligibility',
      'Working hours',
      'Equipment',
      'Security',
      'Communication',
      'Review of this policy',
    ]);
    expect(outline.slides.find((s) => s.title === 'Equipment')?.tables.length).toBe(1);
    expect(outline.slides.find((s) => s.title === 'Communication')?.images.length).toBe(1);
  });

  it('titles slides from the text when there are no headings', async () => {
    const outline = await docxToSlides(new Uint8Array(await fixture('essay.docx')), { fallbackTitle: 'essay' });
    expect(outline.title).toBe('essay');
    expect(outline.slides[0]?.title).toBe('Cities around the world are planting more trees');
    for (const s of outline.slides) expect(s.bullets.length).toBeGreaterThan(0);
  });

  it('says clearly when a file is not a Word document', async () => {
    await expect(docxToSlides(new TextEncoder().encode('not a zip'))).rejects.toThrow();
  });
});

describe('documents written the way people write them', () => {
  it('uses bold lines as headings when there are no heading styles', () => {
    const outline = outlineFromHtml(
      `<p><strong>A Model of Light</strong></p><p><strong>A proposed framework</strong></p>` +
        `<p><strong>1. Introduction</strong></p><p>${sentences(3, 'light')}</p>` +
        `<p><strong>2. Method</strong></p><p>${sentences(3, 'method')}</p>`,
    );
    expect(outline.title).toBe('A Model of Light');
    expect(outline.subtitle).toBe('A proposed framework');
    expect(outline.slides.map((s) => s.title)).toEqual(['Introduction', 'Method']);
  });

  it('does not take a bold sentence or a bold lead-in for a heading', () => {
    const outline = outlineFromHtml(
      `<h1>Report</h1><p><strong>This whole sentence is bold.</strong></p><p><strong>The question is:</strong></p><p>${sentences(2, 'x')}</p>`,
    );
    expect(outline.slides.map((s) => s.title)).not.toContain('This whole sentence is bold.');
    expect(outline.slides.map((s) => s.title)).not.toContain('The question is:');
  });

  it('leaves out contents pages, reference lists and dot-leader lines', () => {
    const outline = outlineFromHtml(
      `<h1>Table of Contents</h1><p>Introduction ........ 1</p><p>Method ……… 4</p>` +
        `<h1>Introduction</h1><p>${sentences(3, 'intro')}</p><p>List of figures……………… 12</p>` +
        `<h1>References</h1><p>Smith, J. (2020). A study. Journal 1, 2–3.</p>`,
    );
    expect(outline.slides.map((s) => s.title)).toEqual(['Introduction']);
    expect(outline.slides[0]?.notes).not.toContain('……');
  });

  it('drops numbers in front of headings', () => {
    const outline = outlineFromHtml(`<h1>1.2 Scope</h1><p>${sentences(2, 'scope')}</p><h1>IV. Results</h1><p>${sentences(2, 'result')}</p>`);
    expect(outline.slides.map((s) => s.title)).toEqual(['Scope', 'Results']);
  });

  it('leaves out an author line under the title, but not an opening paragraph', () => {
    const byline = outlineFromHtml(`<h1 class="doc-title">Paper</h1><p>Author: A. Writer<br>Date: May 2026</p><h1>Abstract</h1><p>${sentences(2, 'a')}</p>`);
    expect(byline.slides.map((s) => s.title)).toEqual(['Abstract']);
    const opening = outlineFromHtml(`<h1 class="doc-title">Paper</h1><p>This report covers the third quarter.</p><h1>Abstract</h1><p>${sentences(2, 'a')}</p>`);
    expect(opening.slides.map((s) => s.title)).toEqual(['Introduction', 'Abstract']);
  });

  it('calls text above the first heading "Overview" when the document has its own Introduction', () => {
    const outline = outlineFromHtml(`<p>${sentences(2, 'cover')}</p><h1>Introduction</h1><p>${sentences(2, 'intro')}</p><h1>Method</h1><p>${sentences(2, 'm')}</p>`);
    expect(outline.slides.map((s) => s.title)).toEqual(['Overview', 'Introduction', 'Method']);
  });

  it('gives a long document a slide per chapter, not per sub-heading', () => {
    const chapter = (c: number): string =>
      `<h1>Chapter ${c}</h1>` + Array.from({ length: 10 }, (_, i) => `<h2>Part ${c}.${i + 1}</h2><p>${sentences(3, `c${c}p${i}`)}</p>`).join('');
    const outline = outlineFromHtml(Array.from({ length: 6 }, (_, c) => chapter(c + 1)).join(''));
    expect(outline.slides.length).toBeLessThanOrEqual(40);
    expect(outline.slides.some((s) => s.title.startsWith('Part'))).toBe(false);
  });

  it('keeps only pictures that browsers and PowerPoint both show', () => {
    const outline = outlineFromHtml(
      `<h1>Figures</h1><p>${sentences(2, 'fig')}</p><p><img src="${PNG_160x100}"><img src="data:image/x-emf;base64,AQAAAA=="><img src="https://example.com/a.png"></p>`,
    );
    expect(outline.slides[0]?.images).toEqual([{ src: PNG_160x100, alt: '' }]);
  });
});

describe('picture sizes', () => {
  it('reads PNG, GIF and JPEG headers, and falls back to 4 × 3', () => {
    expect(imageSize(PNG_160x100)).toEqual({ w: 160, h: 100 });
    const gif = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 30, 0, 20, 0]);
    expect(imageSize(`data:image/gif;base64,${gif.toString('base64')}`)).toEqual({ w: 30, h: 20 });
    // SOI, an APP0 segment of length 4, then SOF0 with height 50 and width 70.
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 50, 0, 70, 3, 0, 0, 0]);
    expect(imageSize(`data:image/jpeg;base64,${jpeg.toString('base64')}`)).toEqual({ w: 70, h: 50 });
    expect(imageSize('data:image/png;base64,!!!')).toEqual({ w: 4, h: 3 });
    expect(imageSize('https://example.com/a.png')).toEqual({ w: 4, h: 3 });
  });
});

describe('docxToPptx', () => {
  it('writes a .pptx with a title, agenda, slides, notes and the theme', async () => {
    const bytes = await docxToPptx(await fixture('policy.docx'), { theme: 'dark' });
    const zip = await JSZip.loadAsync(bytes);
    const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    expect(slides.length).toBe(9); // title + agenda + 7
    const text = async (n: number): Promise<string> => (await zip.file(`ppt/slides/slide${n}.xml`)?.async('string')) ?? '';
    expect(await text(1)).toContain('Remote Work Policy');
    expect(await text(2)).toContain('Agenda');
    expect(await text(1)).toContain('111827'); // the dark background
    const notes = Object.keys(zip.files).filter((n) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n));
    expect(notes.length).toBeGreaterThan(0);
    expect(Object.keys(zip.files).some((n) => n.startsWith('ppt/media/'))).toBe(true);
  });

  it('leaves out the agenda when asked', async () => {
    const zip = await JSZip.loadAsync(await docxToPptx(await fixture('policy.docx'), { agenda: false }));
    expect(Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length).toBe(8);
  });

  it('keeps an edited deck as edited', async () => {
    const deck = toDeck(await docxToSlides(await fixture('policy.docx')));
    deck.title = 'Working from home';
    deck.agenda = false;
    deck.slides = deck.slides.slice(0, 1);
    deck.slides[0]!.bullets = ['One point only'];
    const { buildPptx } = await import('../src/index.js');
    const zip = await JSZip.loadAsync(await buildPptx(deck));
    const slide2 = (await zip.file('ppt/slides/slide2.xml')?.async('string')) ?? '';
    expect(slide2).toContain('One point only');
    expect((await zip.file('ppt/slides/slide1.xml')?.async('string')) ?? '').toContain('Working from home');
  });
});
