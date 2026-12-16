import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { docxToSlides, outlineFromHtml, shortTitle, splitSentences, toBullet } from 'doc-to-slides';
import { agendaColumns, agendaItems, bulletFontSize, slideMedia, toDeck } from '@/tools/word-to-pptx/deck';
import { useHistory } from '@/tools/word-to-pptx/useHistory';

const fixture = async (name: string): Promise<ArrayBuffer> => {
  // Vitest runs from apps/web.
  const buf = await readFile(path.resolve(process.cwd(), 'e2e/fixtures', name));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
};

/** The value, or a failed test if it is missing. */
function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('Expected a value');
  return value;
}

const para = (n: number, topic: string): string =>
  Array.from({ length: n }, (_, i) => `The ${topic} rule number ${i + 1} explains how ${topic} work item ${i + 1} is handled.`).join(' ');

describe('doc-to-slides: sentences and bullets', () => {
  it('keeps abbreviations inside a sentence', () => {
    expect(splitSentences('Bring a laptop, e.g. a ThinkPad. Ask Dr. Rao for help. Done!')).toEqual([
      'Bring a laptop, e.g. a ThinkPad.',
      'Ask Dr. Rao for help.',
      'Done!',
    ]);
  });

  it('makes sentences read like bullets', () => {
    expect(toBullet('However, the office opens at 9.', 28)).toBe('The office opens at 9');
    expect(toBullet('It is important to note that claims need a receipt.', 28)).toBe('Claims need a receipt');
    expect(toBullet('Some roles (such as reception and lab work) are not eligible.', 28)).toBe('Some roles are not eligible');
    expect(toBullet('We cut costs in order to grow.', 28)).toBe('We cut costs to grow');
  });

  it('cuts long sentences into titles where a phrase starts', () => {
    expect(shortTitle('Cities around the world are planting more trees to cope with hotter summers.')).toBe('Cities around the world are planting more trees');
    expect(shortTitle('Planting trees is cheaper than many other ways of cooling a city.')).toBe('Planting trees is cheaper');
    expect(shortTitle('Short and sweet.')).toBe('Short and sweet');
    expect(shortTitle('Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda.')).toBe('Alpha beta gamma delta epsilon zeta eta…');
  });

  it('shortens long sentences, at a clause break when there is one', () => {
    const long = 'The team reviews every request within two working days; requests that need a budget also go to finance before anyone answers the employee.';
    expect(toBullet(long, 14)).toBe('The team reviews every request within two working days');
    const noBreak = Array.from({ length: 20 }, (_, i) => `word${i}`).join(' ');
    expect(toBullet(noBreak, 10)).toBe(`W${Array.from({ length: 10 }, (_, i) => `word${i}`).join(' ').slice(1)}…`);
  });
});

describe('doc-to-slides: outline', () => {
  it('makes one slide per heading, with the title from a lone top heading', () => {
    const outline = outlineFromHtml(
      `<h1>Plan</h1><h2>Goals</h2><p>${para(6, 'goal')}</p><h2>Risks</h2><p>${para(6, 'risk')}</p><ul><li>Budget overrun on hardware</li></ul>`,
      { bulletsPerSlide: 3 },
    );
    expect(outline.title).toBe('Plan');
    expect(outline.slides.map((s) => s.title)).toEqual(['Goals', 'Risks']);
    for (const s of outline.slides) {
      expect(s.bullets.length).toBeLessThanOrEqual(3);
      expect(s.bullets.length + s.suggestions.length).toBeGreaterThan(3);
    }
    expect(outline.slides[1]?.notes).toContain('• Budget overrun on hardware');
  });

  it('uses the Title and Subtitle styles for the cover', () => {
    const outline = outlineFromHtml('<h1 class="doc-title">Annual report</h1><p class="doc-subtitle">2026</p><h1>Sales</h1><p>Sales grew.</p>');
    expect(outline.title).toBe('Annual report');
    expect(outline.subtitle).toBe('2026');
    expect(outline.slides.map((s) => s.title)).toEqual(['Sales']);
  });

  it('splits a long section at its sub-headings and keeps the section name for the agenda', () => {
    const outline = outlineFromHtml(`<h1>A</h1><p>Short.</p><h1>Kit</h1><h2>Laptops</h2><p>${para(8, 'laptop')}</p><h2>Phones</h2><p>${para(8, 'phone')}</p>`);
    expect(outline.slides.map((s) => [s.title, s.section])).toEqual([
      ['A', 'A'],
      ['Laptops', 'Kit'],
      ['Phones', 'Kit'],
    ]);
  });

  it('splits a long section without sub-headings into a few "continued" slides', () => {
    const body = Array.from({ length: 30 }, (_, i) => `<p>${para(3, `topic${i}`)}</p>`).join('');
    const outline = outlineFromHtml(`<h1>One</h1><h1>Two</h1>${body}`);
    const parts = outline.slides.filter((s) => s.section === 'Two');
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.length).toBeLessThanOrEqual(6);
    expect(parts[1]?.title).toBe('Two (continued)');
  });

  it('does not pick two bullets that say the same thing', () => {
    const outline = outlineFromHtml(
      '<h1>Hours</h1><p>Employees should update their calendar status so colleagues know when they are reachable. Overtime rules are the same at home. Breaks follow the leave rules. Lunch is not paid.</p><ul><li>Keep your calendar status up to date.</li></ul>',
      { bulletsPerSlide: 4 },
    );
    const calendar = must(outline.slides[0]).bullets.filter((b) => /calendar/i.test(b));
    expect(calendar).toHaveLength(1);
  });

  it('uses a sentence repeated word for word only once, and drops slides left empty', () => {
    const p = '<p>Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p>';
    const outline = outlineFromHtml(`<h1>A</h1>${p}<h1>B</h1>${p}<h1>C</h1><p>Something else entirely here.</p>`);
    expect(outline.slides.map((s) => s.title)).toEqual(['A', 'C']);
  });

  it('titles slides from the text when the document has no headings', () => {
    const outline = outlineFromHtml(
      `<p>Trees cool cities. ${para(3, 'tree')}</p><p>Water is the hard part. ${para(3, 'water')}</p>`,
    );
    expect(outline.slides.map((s) => s.title)).toEqual(['Trees cool cities', 'Water is the hard part']);
    expect(must(outline.slides[0]).bullets.some((b) => b === 'Trees cool cities')).toBe(false);
  });

  it('keeps pictures and tables with their section', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const outline = outlineFromHtml(
      `<h1>Data</h1><p>See below.</p><table><tr><td>Item</td><td>Cost</td></tr><tr><td>Laptop</td><td>900</td></tr></table><p><img src="${png}" alt="chart"></p><p><img src="https://example.com/x.png"></p>`,
    );
    const s = must(outline.slides[0]);
    expect(s.tables).toEqual([{ rows: [['Item', 'Cost'], ['Laptop', '900']] }]);
    // Only pictures inside the file are kept; links to the web are not fetched.
    expect(s.images).toEqual([{ src: png, alt: 'chart' }]);
  });

  it('reads a real Word file', async () => {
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
    const equipment = must(outline.slides.find((s) => s.title === 'Equipment'));
    expect(equipment.section).toBe('Equipment and security');
    expect(equipment.tables[0]?.rows[0]).toEqual(['Item', 'Provided by', 'Budget']);
    expect(outline.slides.find((s) => s.title === 'Communication')?.images[0]?.src).toMatch(/^data:image\/png;base64,/);
    expect(outline.slides.flatMap((s) => s.bullets).every((b) => b.length > 0 && !b.endsWith('.'))).toBe(true);
  });

  it('reads a Word file without headings', async () => {
    const outline = await docxToSlides(await fixture('essay.docx'), { fallbackTitle: 'essay' });
    expect(outline.title).toBe('essay');
    expect(outline.slides.length).toBe(6);
    expect(outline.slides[2]?.title).toBe('Not every tree suits every street');
  });
});

describe('Word to PowerPoint deck', () => {
  const outline = outlineFromHtml(
    '<h1>Kit</h1><h2>Laptops</h2><p>Laptops are provided.</p><p><img src="data:image/png;base64,AAAA" alt="a"></p><table><tr><td>x</td></tr></table><h2>Phones</h2><p>Phones are provided.</p><h2>Desks</h2><p>Desks are provided.</p><h2>Chairs</h2><p>Chairs are provided.</p>',
  );

  it('turns the agenda on for four or more slides and shows pictures before tables', () => {
    const deck = toDeck(outline);
    expect(deck.agenda).toBe(true);
    const first = must(deck.slides[0]);
    expect(first.images[0]?.include).toBe(true);
    expect(first.tables[0]?.include).toBe(false);
    expect(slideMedia(first).image?.alt).toBe('a');
    expect(slideMedia({ ...first, images: [{ ...must(first.images[0]), include: false }], tables: [{ ...must(first.tables[0]), include: true }] }).table).toBeDefined();
  });

  it('lists each section once in the agenda', () => {
    const deck = toDeck(outline);
    deck.slides = [...deck.slides, { ...must(deck.slides[1]), id: 'x', title: 'Phones (continued)', section: 'Phones' }];
    expect(agendaItems(deck)).toEqual(['Laptops', 'Phones', 'Desks', 'Chairs']);
  });

  it('puts long agendas in two columns and shrinks text on busy slides', () => {
    expect(agendaColumns(['a', 'b'])).toEqual([['a', 'b']]);
    expect(agendaColumns(Array.from({ length: 9 }, (_, i) => `${i}`)).map((c) => c.length)).toEqual([5, 4]);
    expect(bulletFontSize(['short'], false)).toBe(24);
    expect(bulletFontSize([`${'x'.repeat(700)}`], false)).toBe(16);
    expect(bulletFontSize([`${'x'.repeat(200)}`], true)).toBeLessThan(bulletFontSize([`${'x'.repeat(200)}`], false));
  });
});

describe('useHistory', () => {
  it('undoes and redoes, and treats typing in one field as one step', () => {
    const { result } = renderHook(() => useHistory<string>());
    act(() => result.current.reset('a'));
    act(() => result.current.set('ab', 'title'));
    act(() => result.current.set('abc', 'title'));
    act(() => result.current.set('abcX'));
    expect(result.current.value).toBe('abcX');
    act(() => result.current.undo());
    expect(result.current.value).toBe('abc');
    act(() => result.current.undo());
    expect(result.current.value).toBe('a');
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.redo());
    act(() => result.current.redo());
    expect(result.current.value).toBe('abcX');
    expect(result.current.canRedo).toBe(false);
    act(() => result.current.clear());
    expect(result.current.value).toBeNull();
  });
});
