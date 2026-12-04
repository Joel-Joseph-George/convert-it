import { describe, expect, it } from 'vitest';
import { keepImage, looksLetterSpaced, matchGlyphs, groupParagraphs, mergeSpacedLetters, respaceLine, type Glyph } from '@/features/engines/pdfToDocx';

const drawn = (text: string, color = '#000000'): Glyph[] => [...text].map((ch) => ({ ch, color }));

describe('matchGlyphs', () => {
  it('gives each text item the colour it was drawn in', () => {
    const glyphs = [...drawn('Title', '#4f46e5'), ...drawn(' '), ...drawn('Body text')];
    expect(matchGlyphs(['Title', 'Body text'], glyphs).map((m) => m.color)).toEqual(['#4f46e5', '#000000']);
  });

  it('spells each item with only the spaces the page drew', () => {
    const glyphs = drawn('PRODUCT OVERVIEW', '#78716c');
    expect(matchGlyphs(['P R O D U C T OV E RV I E W'], glyphs)).toEqual([{ color: '#78716c', spelled: 'PRODUCT OVERVIEW', spaceBefore: false }]);
  });

  it('notes a space drawn between two items', () => {
    expect(matchGlyphs(['A T', 'A'], drawn('AT A')).map((m) => m.spaceBefore)).toEqual([false, true]);
  });

  it('skips text it cannot match and carries on with the rest', () => {
    const glyphs = [...drawn('Hello', '#ff0000'), ...drawn('World', '#00ff00')];
    expect(matchGlyphs(['Hello', 'Missing', 'World'], glyphs).map((m) => m.color)).toEqual(['#ff0000', undefined, '#00ff00']);
  });
});

describe('looksLetterSpaced', () => {
  it('spots one letter at a time', () => {
    expect(looksLetterSpaced('A T  A  G L A N C E')).toBe(true);
    expect(looksLetterSpaced('A list of a few words')).toBe(false);
  });
});

describe('keepImage', () => {
  it('drops tiny marks and full-page backgrounds', () => {
    expect(keepImage({ width: 8, height: 8 }, 612, 792)).toBe(false);
    expect(keepImage({ width: 612, height: 792 }, 612, 792)).toBe(false);
    expect(keepImage({ width: 200, height: 120 }, 612, 792)).toBe(true);
  });
});

describe('mergeSpacedLetters', () => {
  const letter = (text: string, x: number) => ({ text, x, y: 100, width: 6, size: 10, font: '', bold: false, italic: false });

  it('joins a heading drawn one letter at a time, keeping its word breaks', () => {
    // Letters 4pt apart; the word break is a wider gap.
    const items = [letter('A', 0), letter('T', 10), letter('A', 26), letter('G', 42), letter('O', 52)];
    expect(mergeSpacedLetters(items).map((i) => i.text)).toEqual(['AT A GO']);
  });

  it('leaves short runs and ordinary words alone', () => {
    const items = [letter('a', 0), letter('b', 10), { ...letter('word', 30), width: 24 }];
    expect(mergeSpacedLetters(items).map((i) => i.text)).toEqual(['a', 'b', 'word']);
  });
});

describe('respaceLine', () => {
  const item = (text: string, x: number, extra = {}) => ({ text, x, y: 100, width: 10, size: 10, font: '', bold: false, italic: false, ...extra });

  it('rebuilds a letter-spaced heading from the drawn spaces', () => {
    const line = [item('A T', 0, { spelled: 'AT' }), item('A', 30, { spelled: 'A', spaceBefore: true }), item('G L A N C E', 50, { spelled: 'GLANCE', spaceBefore: true })];
    expect(respaceLine(line).map((i) => i.text).join('')).toBe('AT A GLANCE');
  });

  it('leaves an ordinary line as it is', () => {
    const line = [item('Hello there', 0, { spelled: 'Hellothere' })];
    expect(respaceLine(line)).toEqual(line);
  });
});

describe('groupParagraphs with columns', () => {
  const item = (text: string, x: number, y: number, width = 200) => ({ text, x, y, width, size: 10, font: '', bold: false, italic: false });
  const text = (paras: ReturnType<typeof groupParagraphs>) => paras.map((p) => p.lines.map((l) => l.items.map((i) => i.text).join(' ')).join(' '));

  it('reads two text columns one after the other', () => {
    const paras = groupParagraphs([
      item('Left one', 72, 100), item('Right one', 340, 100),
      item('left two', 72, 112), item('right two', 340, 112),
      item('right three', 340, 124),
    ], 612);
    expect(text(paras)).toEqual(['Left one left two', 'Right one right two right three']);
  });

  it('keeps a row of short figures in row order', () => {
    const paras = groupParagraphs([
      item('Item', 72, 100, 30), item('Price', 300, 100, 30),
      item('Tea', 72, 112, 30), item('3.50', 300, 112, 30),
    ], 612);
    expect(text(paras)).toEqual(['Item Price Tea 3.50']);
  });
});
