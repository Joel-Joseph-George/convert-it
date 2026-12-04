import { describe, expect, it } from 'vitest';
import { asCellValue, cluster, latticeTables, streamTables } from '@/features/engines/pdfTables';
import { groupParagraphs } from '@/features/engines/pdfToDocx';

const word = (text: string, x: number, y: number, width = 30, height = 10) => ({ text, x, y, width, height });

/** A ruled grid: horizontal lines at `ys`, vertical lines at `xs`. */
function grid(xs: number[], ys: number[]) {
  const [left = 0, right = 0] = [xs[0], xs[xs.length - 1]];
  const [top = 0, bottom = 0] = [ys[0], ys[ys.length - 1]];
  return {
    h: ys.map((y) => ({ y, x0: left, x1: right })),
    v: xs.map((x) => ({ x, y0: top, y1: bottom })),
  };
}

describe('cluster', () => {
  it('merges values within the tolerance', () => {
    expect(cluster([10, 11, 50, 51.5, 100], 2)).toEqual([10.5, 50.75, 100]);
  });
});

describe('latticeTables', () => {
  it('places words into the cells of a ruled grid', () => {
    const { h, v } = grid([100, 200, 300], [100, 120, 140]);
    const words = [word('Name', 110, 105), word('Qty', 210, 105), word('Apples', 110, 125), word('12', 210, 125)];
    expect(latticeTables(words, h, v, 600, 800)).toEqual([
      [
        ['Name', 'Qty'],
        ['Apples', '12'],
      ],
    ]);
  });

  it('ignores a box around a paragraph and the page border', () => {
    const box = grid([50, 550], [50, 750]);
    const card = grid([100, 300], [100, 200]);
    const words = [word('Just a sentence in a card', 110, 150, 150)];
    expect(latticeTables(words, [...box.h, ...card.h], [...box.v, ...card.v], 600, 800)).toEqual([]);
  });

  it('keeps two tables on a page apart, top one first', () => {
    const lower = grid([100, 200, 300], [400, 420, 440]);
    const upper = grid([100, 200, 300], [100, 120, 140]);
    const words = [word('B1', 110, 405), word('B2', 210, 405), word('B3', 110, 425), word('B4', 210, 425), word('A1', 110, 105), word('A2', 210, 105), word('A3', 110, 125), word('A4', 210, 125)];
    const tables = latticeTables(words, [...lower.h, ...upper.h], [...lower.v, ...upper.v], 600, 800);
    expect(tables.map((t) => t[0]?.[0])).toEqual(['A1', 'B1']);
  });
});

describe('streamTables', () => {
  it('lines words up into rows and columns by position', () => {
    const words = [word('Item', 50, 100), word('Price', 200, 100), word('Tea', 50, 120), word('3.50', 200, 120)];
    expect(streamTables(words)).toEqual([
      [
        ['Item', 'Price'],
        ['Tea', '3.50'],
      ],
    ]);
  });

  it('leaves out ordinary text and keeps words that touch in one cell', () => {
    const words = [
      word('A heading line', 50, 60, 120),
      word('Plain', 50, 80, 28), word('words', 80, 80, 30),
      word('Item', 50, 100), word('Price', 200, 100),
      word('Green', 50, 120, 28), word('tea', 80, 120, 20), word('3.50', 200, 120),
    ];
    expect(streamTables(words)).toEqual([
      [
        ['Item', 'Price'],
        ['Green tea', '3.50'],
      ],
    ]);
  });

  it('keeps tables apart when text sits between them', () => {
    const words = [
      word('A', 50, 100), word('B', 200, 100), word('C', 50, 120), word('D', 200, 120),
      word('Some notes between the tables', 50, 140, 200),
      word('E', 50, 160), word('F', 200, 160), word('G', 50, 180), word('H', 200, 180),
    ];
    expect(streamTables(words).map((t) => t[0])).toEqual([['A', 'B'], ['E', 'F']]);
  });
});

describe('asCellValue', () => {
  it('turns plain numbers into numbers', () => {
    expect(asCellValue('42')).toBe(42);
    expect(asCellValue('-3.5')).toBe(-3.5);
    expect(asCellValue('1,234.50')).toBe(1234.5);
    expect(asCellValue('0.25')).toBe(0.25);
  });

  it('keeps codes and text as text', () => {
    expect(asCellValue('007')).toBe('007');
    expect(asCellValue('12,34')).toBe('12,34');
    expect(asCellValue('Q3 2026')).toBe('Q3 2026');
  });
});

describe('groupParagraphs', () => {
  const item = (text: string, x: number, y: number, size = 11) => ({ text, x, y, width: text.length * 5, size, font: '', bold: false, italic: false });

  it('joins wrapped lines and splits on a gap or a size change', () => {
    const paras = groupParagraphs([
      item('Title', 72, 60, 24),
      item('First line of a paragraph', 72, 100),
      item('and its second line.', 72, 114),
      item('A new paragraph after a gap.', 72, 160),
    ]);
    expect(paras.map((p) => p.lines.length)).toEqual([1, 2, 1]);
    expect(paras[0]?.size).toBe(24);
  });
});
