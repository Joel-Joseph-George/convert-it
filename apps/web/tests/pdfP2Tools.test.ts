import { describe, it, expect, vi } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PDFDict, PDFDocument, PDFName, PDFString, StandardFonts, degrees } from 'pdf-lib';

// qpdf's WebAssembly is served from /vendor in the app; in tests it is read from node_modules.
const require = createRequire(import.meta.url);
vi.mock('@neslinesli93/qpdf-wasm', async (orig) => {
  const mod = (await orig()) as { default: (o: object) => Promise<unknown> };
  const wasm = path.join(path.dirname(require.resolve('@neslinesli93/qpdf-wasm')), 'qpdf.wasm');
  return { default: (o: object) => mod.default({ ...o, locateFile: () => wasm }) };
});

import { EngineError } from '@/features/engines/types';
import { displayPointToPdf, displayRectToBox } from '@/features/engines/pdfGeometry';
import { addHeaderFooter, cleanStyle, fillTokens, formatDate, slotCenter } from '@/features/engines/pdf/headerFooter';
import { addPageNumbers } from '@/features/engines/pdf/pageNumbers';
import { chooseLayout, fitInto, nUp, orient, resizePages, slotPosition, PAPER_PT } from '@/features/engines/pdf/layout';
import { interleaveOrder, mergeScans } from '@/features/engines/pdf/scans';
import { clampFraction, contentBounds, cropPages, padRect, unionRects } from '@/features/engines/pdf/crop';
import { fillForm, listFields } from '@/features/engines/pdf/formFill';
import { boxToPixels, buildRedactedPdf } from '@/features/engines/pdf/redact';
import { changeLabel, diffPixels } from '@/features/engines/pdf/compare';
import { escapeHtml, htmlBody, plainTextCss, textToHtml } from '@/features/engines/pdf/textPdf';
import { sanitizeHtml } from '@/features/engines/pdf/markdownPdf';
import {
  changePdfSecurity,
  isEncrypted,
  isUnrestricted,
  protectPdf,
  securityArgs,
  type SecuritySettings,
} from '@/features/engines/pdfSecurity';
import {
  pdfHeaderFooterEngine,
  pdfNupEngine,
  pdfPermissionsEngine,
  pdfResizeEngine,
} from '@/features/engines/pdf/engines';
import { duplicatePages, keepParity, reversePages } from '@/tools/pdf-pages/pdfPages';
import { interleaveScans } from '@/tools/instant/interleaveScans';
import { getToolById } from '@/features/registry/tools';
import { searchTools } from '@/features/registry/search';
import { TOOLS } from '@/features/registry/tools';

// ---------- helpers ----------

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('missing value');
  return value;
}

async function makePdf(
  pages: number,
  options: { size?: [number, number]; rotate?: number[]; label?: string; title?: string } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage(options.size ?? [600, 800]);
    page.drawText(`${options.label ?? 'Body'} ${i + 1}`, { x: 100, y: 400, size: 12, font });
    if (options.rotate?.[i]) page.setRotation(degrees(options.rotate[i] ?? 0));
  }
  if (options.title) doc.setTitle(options.title);
  return doc.save();
}

interface TextItem {
  str: string;
  x: number;
  y: number;
}

/** Text on each page with positions in viewport coordinates (after /Rotate, origin top-left), via pdf.js. */
async function pageTexts(
  bytes: Uint8Array,
): Promise<{ items: TextItem[]; text: string; width: number; height: number }[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  const pdf = await task.promise;
  const pages = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: TextItem[] = [];
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      items.push({ str: item.str, x, y });
    }
    pages.push({ items, text: items.map((i) => i.str).join(' '), width: viewport.width, height: viewport.height });
  }
  await task.destroy();
  return pages;
}

const file = (bytes: Uint8Array, name: string, type = 'application/pdf') =>
  new File([bytes.slice().buffer], name, { type });
const ctx = { onProgress: () => {} };
const garbage = new TextEncoder().encode('%PDF-1.7\nthis is not really a pdf at all');

async function expectEngineError(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(EngineError);
  await expect(promise).rejects.toThrow(pattern);
}

let encryptedCache: Uint8Array | null = null;
async function encryptedPdf(): Promise<Uint8Array> {
  encryptedCache ??= await protectPdf(await makePdf(2), 'open-sesame', true);
  return encryptedCache;
}

// ---------- geometry ----------

describe('display geometry', () => {
  const box = { x: 0, y: 0, width: 600, height: 800 };
  it('maps display points for every rotation', () => {
    expect(displayPointToPdf(0, box, 0, 0)).toEqual({ x: 0, y: 800 });
    expect(displayPointToPdf(90, box, 0, 0)).toEqual({ x: 0, y: 0 });
    expect(displayPointToPdf(180, box, 0, 0)).toEqual({ x: 600, y: 0 });
    expect(displayPointToPdf(270, box, 0, 0)).toEqual({ x: 600, y: 800 });
  });
  it('turns a display rectangle into an unrotated box', () => {
    expect(displayRectToBox(0, box, { x: 0.1, y: 0.25, w: 0.5, h: 0.5 })).toEqual({
      x: 60,
      y: 200,
      width: 300,
      height: 400,
    });
    // Turned 90°: the displayed page is 800 wide and 600 tall.
    const r = displayRectToBox(90, box, { x: 0, y: 0, w: 0.5, h: 1 });
    expect(r).toEqual({ x: 0, y: 0, width: 600, height: 400 });
  });
});

// ---------- header & footer ----------

describe('Header & Footer', () => {
  it('fills tokens in any case and leaves unknown words alone', () => {
    const values = { page: 3, pages: 9, file: 'report.pdf', date: '2026-01-02' };
    expect(fillTokens('Page {page} of {PAGES}', values)).toBe('Page 3 of 9');
    expect(fillTokens('{file} · {Date} · {other}', values)).toBe('report.pdf · 2026-01-02 · {other}');
  });

  it('formats dates three ways', () => {
    const d = new Date(2026, 2, 31);
    expect(formatDate(d, 'iso')).toBe('2026-03-31');
    expect(formatDate(d, 'long')).toBe('31 March 2026');
    expect(formatDate(d, 'us')).toBe('3/31/2026');
  });

  it('places slots against the right edges', () => {
    const page = { width: 600, height: 800 };
    const text = { width: 100, height: 10 };
    expect(slotCenter('top-left', page, text, 20)).toEqual({ cx: 70, cy: 775 });
    expect(slotCenter('bottom-right', page, text, 20)).toEqual({ cx: 530, cy: 25 });
    expect(slotCenter('bottom-center', page, text, 20)).toEqual({ cx: 300, cy: 25 });
  });

  it('keeps font size and margin sensible', () => {
    expect(cleanStyle({ fontSize: 0, margin: -5 }, { fontSize: 10, margin: 28 })).toEqual({ fontSize: 10, margin: 0 });
    expect(cleanStyle({ fontSize: 500, margin: 9999 }, { fontSize: 10, margin: 28 })).toEqual({
      fontSize: 72,
      margin: 400,
    });
    expect(cleanStyle({ fontSize: Number.NaN }, { fontSize: 11, margin: 28 })).toEqual({ fontSize: 11, margin: 28 });
  });

  it('writes header and footer text in its slots, skipping the cover', async () => {
    const out = await addHeaderFooter(await makePdf(3), {
      slots: {
        'top-left': '{file}',
        'top-right': '{date}',
        'bottom-center': 'Page {page} of {pages}',
        'bottom-left': '',
      },
      fontSize: 10,
      margin: 28,
      start: 1,
      skipFirst: true,
      fileName: 'minutes.pdf',
      date: '2026-04-01',
    });
    const pages = await pageTexts(out);
    expect(pages[0]?.text).toBe('Body 1');
    expect(pages[1]?.text).toContain('minutes.pdf');
    expect(pages[1]?.text).toContain('2026-04-01');
    expect(pages[1]?.text).toContain('Page 1 of 2');
    expect(pages[2]?.text).toContain('Page 2 of 2');
    const header = pages[1]?.items.find((i) => i.str === 'minutes.pdf');
    const footer = pages[1]?.items.find((i) => i.str === 'Page 1 of 2');
    expect(header && header.y < 60 && header.x < 60).toBe(true);
    expect(footer && footer.y > 740).toBe(true);
  });

  it('reads the right way up on rotated pages', async () => {
    const out = await addHeaderFooter(await makePdf(1, { rotate: [90] }), {
      slots: { 'bottom-center': 'FOOTER' },
      fontSize: 10,
      margin: 20,
      start: 1,
      skipFirst: false,
      fileName: 'x.pdf',
      date: '',
    });
    const [page] = await pageTexts(out);
    const footer = page?.items.find((i) => i.str === 'FOOTER');
    expect(page?.width).toBe(800);
    expect(footer && footer.y > (page?.height ?? 0) - 40).toBe(true);
    expect(footer && Math.abs(footer.x - 400) < 40).toBe(true);
  });

  it('drops characters Helvetica cannot write instead of failing', async () => {
    const out = await addHeaderFooter(await makePdf(1), {
      slots: { 'top-center': 'Résumé 日本 ok\nline' },
      fontSize: 10,
      margin: 28,
      start: 1,
      skipFirst: false,
      fileName: '',
      date: '',
    });
    const text = (await pageTexts(out))[0]?.text ?? '';
    expect(text).toMatch(/Résumé\s+ok line/);
    expect(text).not.toContain('日本');
  });

  it('Add Page Numbers still numbers pages through the shared code', async () => {
    const out = await addPageNumbers(await makePdf(2), {
      position: 'top-right',
      format: 'n-of-total',
      start: 1,
      fontSize: 11,
      margin: 28,
      skipFirst: false,
    });
    const pages = await pageTexts(out);
    const label = pages[1]?.items.find((i) => i.str === '2 of 2');
    expect(label && label.x > 450 && label.y < 60).toBe(true);
  });

  it('the engine asks for some text and names the output', async () => {
    const empty = Object.fromEntries(
      ['headerLeft', 'headerCenter', 'headerRight', 'footerLeft', 'footerCenter', 'footerRight'].map((k) => [k, ' ']),
    );
    await expectEngineError(
      pdfHeaderFooterEngine.run([file(await makePdf(1), 'a.pdf')], empty, 'pdf', ctx),
      /at least one/,
    );
    const [res] = await pdfHeaderFooterEngine.run(
      [file(await makePdf(1), 'a.pdf')],
      { footerCenter: '{page}' },
      'pdf',
      ctx,
    );
    expect(res?.filename).toBe('a_header-footer.pdf');
  });

  it('reports locked and broken PDFs plainly', async () => {
    const opts = {
      slots: { 'top-left': 'x' },
      fontSize: 10,
      margin: 28,
      start: 1,
      skipFirst: false,
      fileName: '',
      date: '',
    };
    await expectEngineError(addHeaderFooter(await encryptedPdf(), opts, '"locked.pdf"'), /password protected/);
    await expectEngineError(addHeaderFooter(garbage, opts, '"broken.pdf"'), /could not be read/);
  });
});

// ---------- resize, margins and N-up ----------

describe('layout maths', () => {
  it('fits and centres content in a box', () => {
    expect(fitInto({ width: 100, height: 200 }, { x: 0, y: 0, width: 100, height: 100 })).toEqual({
      x: 25,
      y: 0,
      scale: 0.5,
    });
    expect(fitInto({ width: 0, height: 10 }, { x: 5, y: 5, width: 10, height: 10 }).scale).toBe(0);
  });

  it('orients paper to the page or to the choice', () => {
    expect(orient(PAPER_PT.a4, 'auto', { width: 800, height: 600 })).toEqual([841.89, 595.28]);
    expect(orient(PAPER_PT.a4, 'auto', { width: 600, height: 800 })).toEqual([595.28, 841.89]);
    expect(orient(PAPER_PT.a4, 'portrait', { width: 800, height: 600 })).toEqual([595.28, 841.89]);
    expect(orient(PAPER_PT.letter, 'landscape', { width: 10, height: 20 })).toEqual([792, 612]);
  });

  it('picks the grid and sheet orientation that show pages biggest', () => {
    const a4 = { width: 595.28, height: 841.89 };
    expect(chooseLayout(2, PAPER_PT.a4, a4, 0, 0)).toEqual({ sheet: [841.89, 595.28], cols: 2, rows: 1 });
    expect(chooseLayout(4, PAPER_PT.a4, a4, 0, 0)).toEqual({ sheet: [595.28, 841.89], cols: 2, rows: 2 });
    expect(chooseLayout(6, PAPER_PT.a4, a4, 0, 0)).toEqual({ sheet: [841.89, 595.28], cols: 3, rows: 2 });
    expect(chooseLayout(9, PAPER_PT.a4, a4, 0, 0)).toEqual({ sheet: [595.28, 841.89], cols: 3, rows: 3 });
    // Landscape slides, 2 per sheet: stacked on a portrait sheet.
    expect(chooseLayout(2, PAPER_PT.a4, { width: 960, height: 540 }, 0, 0)).toEqual({
      sheet: [595.28, 841.89],
      cols: 1,
      rows: 2,
    });
  });

  it('orders slots across or down', () => {
    expect([0, 1, 2, 3].map((n) => slotPosition(n, 2, 2, 'across'))).toEqual([
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 0, row: 1 },
      { col: 1, row: 1 },
    ]);
    expect([0, 1, 2, 3].map((n) => slotPosition(n, 2, 2, 'down'))).toEqual([
      { col: 0, row: 0 },
      { col: 0, row: 1 },
      { col: 1, row: 0 },
      { col: 1, row: 1 },
    ]);
  });
});

describe('Resize pages and add margins', () => {
  it('turns every page into A4, scaling content to fit, text still selectable', async () => {
    const input = await makePdf(2, { size: [400, 500], title: 'Kept title' });
    const out = await resizePages(input, { mode: 'paper', paper: 'a4', orientation: 'portrait', margin: 0 });
    const doc = await PDFDocument.load(out, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(2);
    for (const p of doc.getPages()) {
      expect(p.getWidth()).toBeCloseTo(595.28, 1);
      expect(p.getHeight()).toBeCloseTo(841.89, 1);
    }
    expect(doc.getTitle()).toBe('Kept title');
    const pages = await pageTexts(out);
    expect(pages[1]?.text).toBe('Body 2');
  });

  it('follows each page’s orientation with "auto", and keeps rotated pages upright', async () => {
    const input = await makePdf(2, { rotate: [0, 90] });
    const out = await resizePages(input, { mode: 'paper', paper: 'letter', orientation: 'auto', margin: 36 });
    const doc = await PDFDocument.load(out);
    expect([doc.getPage(0).getWidth(), doc.getPage(0).getHeight()]).toEqual([612, 792]);
    expect([doc.getPage(1).getWidth(), doc.getPage(1).getHeight()]).toEqual([792, 612]);
    expect(doc.getPage(1).getRotation().angle).toBe(0);
    // The rotated page's text is drawn turned, as it was shown: it reads top to bottom on the left half.
    const pages = await pageTexts(out);
    expect(pages[1]?.text).toBe('Body 2');
  });

  it('adds a margin around each page without scaling', async () => {
    const mm10 = (10 * 72) / 25.4;
    const out = await resizePages(await makePdf(1), { mode: 'margin', paper: 'a4', orientation: 'auto', margin: mm10 });
    const page = (await PDFDocument.load(out)).getPage(0);
    expect(page.getWidth()).toBeCloseTo(600 + 2 * mm10, 3);
    expect(page.getHeight()).toBeCloseTo(800 + 2 * mm10, 3);
    const [text] = await pageTexts(out);
    const body = text?.items.find((i) => i.str === 'Body 1');
    // Drawn at (100, 400) on the original page; now shifted by the margin.
    expect(body?.x).toBeCloseTo(100 + mm10, 0);
  });

  it('refuses a margin that leaves no room', async () => {
    await expectEngineError(
      resizePages(await makePdf(1), { mode: 'paper', paper: 'a5', orientation: 'auto', margin: 300 }),
      /margin/,
    );
  });

  it('keeps blank pages (no content stream) as blank pages', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    const out = await resizePages(await doc.save(), { mode: 'paper', paper: 'a4', orientation: 'auto', margin: 0 });
    expect((await PDFDocument.load(out)).getPageCount()).toBe(1);
  });

  it('the engine converts millimetres and names the file', async () => {
    const [res] = await pdfResizeEngine.run(
      [file(await makePdf(1), 'deck.pdf')],
      { mode: 'paper', paper: 'letter', margin: 0 },
      'pdf',
      ctx,
    );
    expect(res?.filename).toBe('deck_letter.pdf');
    const [res2] = await pdfResizeEngine.run(
      [file(await makePdf(1), 'deck.pdf')],
      { mode: 'margin', margin: 25.4 },
      'pdf',
      ctx,
    );
    const page = (await PDFDocument.load(new Uint8Array(await (res2 as { blob: Blob }).blob.arrayBuffer()))).getPage(0);
    expect(res2?.filename).toBe('deck_margins.pdf');
    expect(page.getWidth()).toBeCloseTo(744, 3);
  });

  it('reports locked and broken PDFs', async () => {
    const opts = { mode: 'paper' as const, paper: 'a4' as const, orientation: 'auto' as const, margin: 0 };
    await expectEngineError(resizePages(await encryptedPdf(), opts), /password protected/);
    await expectEngineError(resizePages(garbage, opts), /could not be read/);
  });
});

describe('N-up', () => {
  it('puts 4 pages per sheet, across then down', async () => {
    const out = await nUp(await makePdf(6, { size: [595.28, 841.89] }), {
      perSheet: 4,
      order: 'across',
      paper: 'auto',
      gap: 0,
      margin: 0,
      border: true,
    });
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(2);
    const [sheet1, sheet2] = await pageTexts(out);
    const pos = (s: string) => must(sheet1?.items.find((i) => i.str === s));
    expect(pos('Body 2').x).toBeGreaterThan(pos('Body 1').x);
    expect(pos('Body 3').y).toBeGreaterThan(pos('Body 1').y);
    expect(sheet2?.text).toBe('Body 5 Body 6');
  });

  it('turns the sheet landscape for 2-up and orders down when asked', async () => {
    const out = await nUp(await makePdf(4), {
      perSheet: 2,
      order: 'down',
      paper: 'a4',
      gap: 10,
      margin: 10,
      border: false,
    });
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(841.89, 1);
    const out9 = await nUp(await makePdf(10), {
      perSheet: 9,
      order: 'down',
      paper: 'a4',
      gap: 0,
      margin: 0,
      border: false,
    });
    const sheets = await pageTexts(out9);
    expect(sheets).toHaveLength(2);
    const pos = (s: string) => must(sheets[0]?.items.find((i) => i.str === s));
    // Down then across: page 2 is under page 1.
    expect(pos('Body 2').y).toBeGreaterThan(pos('Body 1').y);
    expect(Math.abs(pos('Body 2').x - pos('Body 1').x)).toBeLessThan(1);
  });

  it('handles a large PDF (500 pages) in reasonable time', async () => {
    const input = await makePdf(500);
    const started = Date.now();
    const out = await nUp(input, { perSheet: 9, order: 'across', paper: 'auto', gap: 0, margin: 0, border: false });
    expect((await PDFDocument.load(out)).getPageCount()).toBe(56);
    expect(Date.now() - started).toBeLessThan(20_000);
  }, 30_000);

  it('the engine falls back to 4 per sheet for odd values', async () => {
    const [res] = await pdfNupEngine.run([file(await makePdf(4), 'h.pdf')], { perSheet: '5' }, 'pdf', ctx);
    expect(res?.filename).toBe('h_4-up.pdf');
  });

  it('reports locked PDFs', async () => {
    await expectEngineError(
      nUp(await encryptedPdf(), { perSheet: 2, order: 'across', paper: 'auto', gap: 0, margin: 0, border: false }),
      /password protected/,
    );
  });
});

// ---------- merge front and back scans ----------

describe('Merge front and back scans', () => {
  it('interleaves with the backs reversed or in order', () => {
    expect(interleaveOrder(3, 3, true)).toEqual([
      { from: 'front', index: 0 },
      { from: 'back', index: 2 },
      { from: 'front', index: 1 },
      { from: 'back', index: 1 },
      { from: 'front', index: 2 },
      { from: 'back', index: 0 },
    ]);
    expect(interleaveOrder(2, 2, false).map((r) => `${r.from[0]}${r.index}`)).toEqual(['f0', 'b0', 'f1', 'b1']);
    // Extra pages go at the end.
    expect(interleaveOrder(3, 1, false).map((r) => `${r.from[0]}${r.index}`)).toEqual(['f0', 'b0', 'f1', 'f2']);
  });

  it('builds one PDF in reading order', async () => {
    const fronts = await makePdf(3, { label: 'Front' });
    const backs = await makePdf(3, { label: 'Back' });
    const { bytes, pages, mismatch } = await mergeScans(fronts, backs, { backsReversed: true });
    expect(pages).toBe(6);
    expect(mismatch).toBe(false);
    expect((await pageTexts(bytes)).map((p) => p.text)).toEqual([
      'Front 1',
      'Back 3',
      'Front 2',
      'Back 2',
      'Front 3',
      'Back 1',
    ]);
  });

  it('the simple tool asks for the second file, can swap files, and says when counts differ', async () => {
    const fronts = file(await makePdf(2, { label: 'Front' }), 'fronts.pdf');
    const backs = file(await makePdf(1, { label: 'Back' }), 'backs.pdf');
    const one = await interleaveScans.run({ text: '', files: [fronts] }, {});
    expect(one[0]).toMatchObject({ kind: 'message', tone: 'info' });
    const out = await interleaveScans.run(
      { text: '', files: [backs, fronts] },
      { frontsFile: 'second', backsReversed: false },
    );
    expect(out[0]).toMatchObject({ kind: 'message', tone: 'info' });
    const result = out[1];
    if (result?.kind !== 'file') throw new Error('expected a file');
    expect(result.filename).toBe('fronts_merged.pdf');
    const texts = (await pageTexts(new Uint8Array(await result.blob.arrayBuffer()))).map((p) => p.text);
    expect(texts).toEqual(['Front 1', 'Back 1', 'Front 2']);
    const bad = await interleaveScans.run({ text: '', files: [file(garbage, 'x.pdf'), backs] }, {});
    expect(bad[0]).toMatchObject({ kind: 'message', tone: 'error' });
  });
});

// ---------- crop ----------

describe('Crop PDF', () => {
  function image(
    width: number,
    height: number,
    ink: { x: number; y: number; w: number; h: number }[],
  ): Uint8ClampedArray {
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (const r of ink) {
      for (let y = r.y; y < r.y + r.h; y++) {
        for (let x = r.x; x < r.x + r.w; x++) {
          const i = (y * width + x) * 4;
          data[i] = 20;
          data[i + 1] = 20;
          data[i + 2] = 20;
        }
      }
    }
    return data;
  }

  it('finds the content inside white margins', () => {
    expect(contentBounds(image(100, 200, [{ x: 10, y: 20, w: 30, h: 40 }]), 100, 200)).toEqual({
      x: 0.1,
      y: 0.1,
      w: 0.3,
      h: 0.2,
    });
    expect(contentBounds(image(10, 10, []), 10, 10)).toBeNull();
    // Near-white specks (scanner dust) don't count.
    const dusty = image(10, 10, []);
    dusty.fill(250, 0, 4);
    expect(contentBounds(dusty, 10, 10)).toBeNull();
  });

  it('pads, joins and clamps rectangles', () => {
    const padded = padRect({ x: 0.005, y: 0.5, w: 0.2, h: 0.2 }, 0.01);
    expect(padded.x).toBe(0);
    expect(padded.y).toBeCloseTo(0.49);
    expect(padded.w).toBeCloseTo(0.215);
    expect(padded.h).toBeCloseTo(0.22);
    expect(unionRects([{ x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, null, { x: 0.5, y: 0.6, w: 0.1, h: 0.1 }])).toEqual({
      x: 0.1,
      y: 0.1,
      w: 0.5,
      h: 0.6,
    });
    expect(unionRects([null])).toBeNull();
    const clamped = clampFraction({ x: -1, y: 2, w: 0, h: 5 });
    expect(Object.values(clamped).map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0.98, 0.02, 0.02]);
  });

  it('sets the CropBox on the chosen pages only, honouring rotation', async () => {
    const input = await makePdf(3, { rotate: [0, 90, 0] });
    const rect = { x: 0.1, y: 0.2, w: 0.5, h: 0.5 };
    const out = await cropPages(input, (i) => (i < 2 ? rect : null));
    const doc = await PDFDocument.load(out);
    const first = doc.getPage(0).getCropBox();
    expect([first.x, first.y, first.width, first.height].map((v) => Math.round(v))).toEqual([60, 240, 300, 400]);
    // Page 2 is shown 800 × 600: 10% from the left of the display is 10% up from the bottom of the page.
    const turned = doc.getPage(1).getCropBox();
    expect(turned.width).toBeCloseTo(300);
    expect(turned.height).toBeCloseTo(400);
    expect(turned.y).toBeCloseTo(80);
    expect(doc.getPage(2).getCropBox()).toEqual({ x: 0, y: 0, width: 600, height: 800 });
    // The content is hidden, not deleted.
    expect((await pageTexts(out))[0]?.text).toBe('Body 1');
  });

  it('needs at least one page, and reports locked PDFs', async () => {
    await expectEngineError(
      cropPages(await makePdf(1), () => null),
      /at least one page/,
    );
    await expectEngineError(
      cropPages(await encryptedPdf(), () => ({ x: 0, y: 0, w: 1, h: 1 })),
      /password protected/,
    );
  });
});

// ---------- fill form ----------

async function formPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const p1 = doc.addPage([600, 800]);
  const p2 = doc.addPage([600, 800]);
  const form = doc.getForm();
  const name = form.createTextField('applicant.name');
  name.addToPage(p1, { x: 50, y: 700, width: 300, height: 24 });
  name.enableRequired();
  const notes = form.createTextField('notes');
  notes.enableMultiline();
  notes.setMaxLength(20);
  notes.addToPage(p2, { x: 50, y: 600, width: 300, height: 80 });
  const agree = form.createCheckBox('agree');
  agree.addToPage(p1, { x: 50, y: 650, width: 16, height: 16 });
  const country = form.createDropdown('country');
  country.addOptions(['France', 'India', 'Peru']);
  country.addToPage(p1, { x: 50, y: 600, width: 200, height: 24 });
  const size = form.createRadioGroup('size');
  size.addOptionToPage('S', p2, { x: 50, y: 500, width: 16, height: 16 });
  size.addOptionToPage('L', p2, { x: 80, y: 500, width: 16, height: 16 });
  const toppings = form.createOptionList('toppings');
  toppings.addOptions(['Cheese', 'Olives', 'Basil']);
  toppings.enableMultiselect();
  toppings.addToPage(p2, { x: 50, y: 300, width: 200, height: 80 });
  const fixed = form.createTextField('fixed');
  fixed.setText('Do not change');
  fixed.enableReadOnly();
  fixed.addToPage(p2, { x: 50, y: 200, width: 200, height: 24 });
  return doc.save();
}

describe('Fill PDF Form', () => {
  it('lists every field with its kind, options and page', async () => {
    const { fields, xfa } = await listFields(await formPdf());
    expect(xfa).toBe(false);
    const byName = Object.fromEntries(fields.map((f) => [f.name, f]));
    expect(byName['applicant.name']).toMatchObject({ kind: 'text', page: 0, required: true, value: '' });
    expect(byName.notes).toMatchObject({ kind: 'text', multiline: true, maxLength: 20, page: 1 });
    expect(byName.agree).toMatchObject({ kind: 'checkbox', value: false, page: 0 });
    expect(byName.country).toMatchObject({ kind: 'dropdown', options: ['France', 'India', 'Peru'] });
    expect(byName.size).toMatchObject({ kind: 'radio', options: ['S', 'L'], page: 1 });
    expect(byName.toppings).toMatchObject({ kind: 'list', multiSelect: true });
    expect(byName.fixed).toMatchObject({ readOnly: true, value: 'Do not change' });
  });

  it('fills the values, keeps read-only fields, and trims to the max length', async () => {
    const out = await fillForm(
      await formPdf(),
      {
        'applicant.name': 'Ada Lovelace',
        notes: 'a much longer note than twenty characters',
        agree: true,
        country: 'Peru',
        size: 'L',
        toppings: ['Olives', 'Basil', 'Not an option'],
        fixed: 'Hacked',
      },
      { flatten: false },
    );
    const { fields } = await listFields(out);
    const byName = Object.fromEntries(fields.map((f) => [f.name, f.value]));
    expect(byName).toMatchObject({
      'applicant.name': 'Ada Lovelace',
      notes: 'a much longer note t',
      agree: true,
      country: 'Peru',
      size: 'L',
      toppings: ['Olives', 'Basil'],
      fixed: 'Do not change',
    });
  });

  it('can clear values and flatten the form', async () => {
    const filled = await fillForm(await formPdf(), { 'applicant.name': 'Grace', agree: true }, { flatten: false });
    const cleared = await fillForm(filled, { agree: false, country: '' }, { flatten: true });
    const doc = await PDFDocument.load(cleared);
    expect(doc.getForm().getFields()).toHaveLength(0);
    expect((await pageTexts(cleared))[0]?.text).toContain('Grace');
  });

  it('names the field when its text can’t be written with the form font', async () => {
    await expectEngineError(
      fillForm(await formPdf(), { 'applicant.name': '日本語' }, { flatten: false }),
      /"applicant.name" contains characters/,
    );
  });

  it('removes an XFA form so readers show the AcroForm values', async () => {
    const doc = await PDFDocument.load(await formPdf());
    doc.catalog.getOrCreateAcroForm().dict.set(PDFName.of('XFA'), doc.context.obj([]));
    const input = await doc.save();
    expect((await listFields(input)).xfa).toBe(true);
    const out = await fillForm(input, { 'applicant.name': 'X' }, { flatten: false });
    expect((await listFields(out)).xfa).toBe(false);
  });

  it('a PDF without a form has no fields; locked and broken PDFs are reported', async () => {
    expect((await listFields(await makePdf(1))).fields).toEqual([]);
    await expectEngineError(listFields(await encryptedPdf(), '"locked.pdf"'), /password protected/);
    await expectEngineError(fillForm(garbage, {}, { flatten: false }), /could not be read/);
  });
});

// ---------- secure redaction ----------

describe('Redact PDF', () => {
  it('rounds boxes outwards and bleeds a pixel', () => {
    expect(boxToPixels({ x: 0.101, y: 0.2, w: 0.3, h: 0.0001 }, 100, 100)).toEqual({ x: 9, y: 19, w: 33, h: 3 });
    expect(boxToPixels({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 }, 100, 100)).toEqual({ x: 89, y: 89, w: 11, h: 11 });
    expect(boxToPixels({ x: 0, y: 0, w: 1, h: 1 }, 50, 40, 0)).toEqual({ x: 0, y: 0, w: 50, h: 40 });
  });

  /** A white JPEG-free raster: a 1×1 PNG stands in for the burned page image. */
  const PNG_1PX = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='),
    (c) => c.charCodeAt(0),
  );

  async function secretPdf(): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.setTitle('Secret title');
    doc.setAuthor('Secret author');
    const p1 = doc.addPage([600, 800]);
    p1.drawText('SECRET-ACCOUNT-1234', { x: 72, y: 700, size: 14, font });
    const p2 = doc.addPage([600, 800]);
    p2.drawText('Public page', { x: 72, y: 700, size: 14, font });
    const p3 = doc.addPage([800, 600]);
    p3.setRotation(degrees(90));
    p3.drawText('Another secret', { x: 72, y: 500, size: 14, font });
    const field = doc.getForm().createTextField('ssn');
    field.setText('123-45-6789');
    field.addToPage(p1, { x: 72, y: 600, width: 200, height: 24 });
    return doc.save();
  }

  it('rebuilds redacted pages as images: their text is gone, other pages are untouched', async () => {
    const calls: { page: number; boxes: number }[] = [];
    const { bytes, redactedPages } = await buildRedactedPdf(
      await secretPdf(),
      new Map([
        [0, [{ x: 0.1, y: 0.1, w: 0.5, h: 0.05 }]],
        [2, [{ x: 0, y: 0, w: 0.2, h: 0.2 }]],
        [7, [{ x: 0, y: 0, w: 1, h: 1 }]],
        [1, []],
      ]),
      async (page, boxes) => {
        calls.push({ page, boxes: boxes.length });
        return { bytes: PNG_1PX, kind: 'png' };
      },
    );
    expect(redactedPages).toBe(2);
    expect(calls).toEqual([
      { page: 0, boxes: 1 },
      { page: 2, boxes: 1 },
    ]);
    const pages = await pageTexts(bytes);
    expect(pages.map((p) => p.text)).toEqual(['', 'Public page', '']);
    // The rotated page keeps its displayed shape, upright.
    expect([pages[2]?.width, pages[2]?.height]).toEqual([600, 800]);
    // Nothing of the secrets is left anywhere in the file, not even in the raw bytes.
    const raw = new TextDecoder('latin1').decode(bytes);
    for (const secret of ['SECRET-ACCOUNT', '123-45-6789', 'Secret title', 'Secret author', 'Another secret']) {
      expect(raw).not.toContain(secret);
    }
    const doc = await PDFDocument.load(bytes);
    expect(doc.getForm().getFields()).toHaveLength(0);
    expect(doc.getTitle()).toBeUndefined();
  });

  it('cuts kept pages loose so links, comments and fields cannot drag a redacted page along', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const secret = doc.addPage([600, 800]);
    secret.drawText('HIDDEN-SALARY-9876', { x: 72, y: 700, size: 14, font });
    const kept = doc.addPage([600, 800]);
    kept.drawText('Contents', { x: 72, y: 700, size: 14, font });
    const ctx = doc.context;
    // A comment on the redacted page, answered from the kept page.
    const note = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [0, 0, 10, 10],
        Contents: PDFString.of('HIDDEN-NOTE'),
        P: secret.ref,
      }),
    );
    secret.node.set(PDFName.of('Annots'), ctx.obj([note]));
    const annots = [
      // Table-of-contents link to the redacted page.
      ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [72, 690, 200, 710], Dest: [secret.ref, PDFName.of('Fit')] }),
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [72, 600, 200, 620],
        A: { S: 'GoTo', D: [secret.ref, PDFName.of('Fit')] },
      }),
      ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 10, 10], IRT: note, Contents: PDFString.of('Reply') }),
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [72, 500, 200, 520],
        A: { S: 'URI', URI: PDFString.of('https://example.com/') },
      }),
    ];
    kept.node.set(PDFName.of('Annots'), ctx.obj(annots.map((a) => ctx.register(a))));
    // One field with a widget on each page.
    const field = doc.getForm().createTextField('salary');
    field.setText('HIDDEN-FIELD-555');
    field.addToPage(secret, { x: 72, y: 600, width: 200, height: 24 });
    field.addToPage(kept, { x: 72, y: 400, width: 200, height: 24 });
    const { bytes } = await buildRedactedPdf(
      await doc.save(),
      new Map([[0, [{ x: 0, y: 0, w: 0.1, h: 0.1 }]]]),
      async () => ({
        bytes: PNG_1PX,
        kind: 'png',
      }),
    );
    const raw = new TextDecoder('latin1').decode(bytes);
    expect(raw).not.toContain('HIDDEN-SALARY');
    expect(raw).not.toContain('HIDDEN-NOTE');
    const out = await PDFDocument.load(bytes);
    // Only the two output pages exist in the file: no stray copy of the original page 1.
    const pageObjects = out.context
      .enumerateIndirectObjects()
      .filter(([, obj]) => obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Page'));
    expect(pageObjects).toHaveLength(2);
    // The kept page keeps its text, its visible field value (flattened) and its web link.
    const texts = await pageTexts(bytes);
    expect(texts[1]?.text).toContain('Contents');
    const keptAnnots = must(out.getPage(1).node.Annots());
    expect(keptAnnots.size()).toBe(1);
    const link = must(keptAnnots.lookupMaybe(0, PDFDict)?.lookupMaybe(PDFName.of('A'), PDFDict));
    expect(link.lookupMaybe(PDFName.of('URI'), PDFString)?.decodeText()).toBe('https://example.com/');
  });

  it('keeps form answers on kept pages when Helvetica cannot redraw them', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([600, 800]);
    const kept = doc.addPage([600, 800]);
    const field = doc.getForm().createTextField('name');
    field.addToPage(kept, { x: 72, y: 600, width: 200, height: 24 });
    field.setText('Plain');
    doc.getForm().updateFieldAppearances();
    // Another field holds a value with no appearance that Helvetica can't draw, so a plain flatten() throws.
    const other = doc.getForm().createTextField('greek');
    other.addToPage(kept, { x: 72, y: 500, width: 200, height: 24 });
    other.setText('\u03a9mega');
    for (const widget of other.acroField.getWidgets()) widget.dict.delete(PDFName.of('AP'));
    const { bytes } = await buildRedactedPdf(
      await doc.save({ updateFieldAppearances: false }),
      new Map([[0, [{ x: 0, y: 0, w: 1, h: 1 }]]]),
      async () => ({
        bytes: PNG_1PX,
        kind: 'png',
      }),
    );
    // The kept page still shows the answer's existing appearance, flattened into its content.
    const texts = await pageTexts(bytes);
    expect(texts[1]?.text).toContain('Plain');
  });

  it('needs a box, can be cancelled, and reports locked PDFs', async () => {
    const raster = async () => ({ bytes: PNG_1PX, kind: 'png' as const });
    await expectEngineError(buildRedactedPdf(await secretPdf(), new Map(), raster), /at least one box/);
    const controller = new AbortController();
    controller.abort();
    await expectEngineError(
      buildRedactedPdf(await secretPdf(), new Map([[0, [{ x: 0, y: 0, w: 1, h: 1 }]]]), raster, {
        signal: controller.signal,
      }),
      /Cancelled/,
    );
    await expectEngineError(
      buildRedactedPdf(await encryptedPdf(), new Map([[0, [{ x: 0, y: 0, w: 1, h: 1 }]]]), raster),
      /password protected/,
    );
  });
});

// ---------- compare ----------

describe('Compare PDFs', () => {
  const solid = (w: number, h: number, v: number) => ({
    data: new Uint8ClampedArray(w * h * 4).fill(v),
    width: w,
    height: h,
  });

  it('counts changed pixels and ignores faint differences', () => {
    const a = solid(4, 4, 255);
    const b = solid(4, 4, 255);
    b.data.set([0, 0, 0, 255], 0);
    b.data.set([240, 240, 240, 255], 4);
    const d = diffPixels(a, b);
    expect(d.changed).toBe(1);
    expect(d.total).toBe(16);
    expect([...d.overlay.slice(0, 4)]).toEqual([220, 38, 38, 255]);
    expect([...d.overlay.slice(4, 8)]).toEqual([255, 255, 255, 255]);
  });

  it('counts area only one page covers as changed', () => {
    const d = diffPixels(solid(2, 2, 255), solid(2, 3, 255));
    expect(d).toMatchObject({ changed: 2, total: 6, width: 2, height: 3 });
    expect(diffPixels(solid(0, 0, 0), solid(2, 2, 255)).changed).toBe(4);
  });

  it('labels the changed share', () => {
    expect(changeLabel(0, 100)).toBe('0%');
    expect(changeLabel(1, 10_000)).toBe('<0.1%');
    expect(changeLabel(34, 1000)).toBe('3.4%');
  });
});

// ---------- text and HTML to PDF ----------

describe('Text to PDF and HTML to PDF', () => {
  it('escapes text and keeps paragraphs and line breaks', () => {
    expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
    const html = textToHtml('﻿line 1\r\nline\t2\n\n\n<script>alert(1)</script>\f');
    expect(html).toBe(
      '<p class="plain">line 1\nline    2</p>\n<p class="plain">&lt;script&gt;alert(1)&lt;/script&gt;</p>',
    );
    expect(textToHtml('   \n\n ')).toBe('');
  });

  it('sizes plain text in points', () => {
    expect(plainTextCss(12)).toContain('font-size: 16px');
    expect(plainTextCss(1000)).toContain('font-size: 37.3px');
    expect(plainTextCss(Number.NaN)).toContain('font-size: 16px');
  });

  it('takes the body and title of an HTML document', () => {
    expect(htmlBody('<html><head><title> Report </title></head><body><h1>Hi</h1></body></html>')).toEqual({
      body: '<h1>Hi</h1>',
      title: 'Report',
    });
    expect(htmlBody('<p>bare</p>').body).toBe('<p>bare</p>');
  });

  it('sanitises HTML: no scripts, no handlers, nothing that loads from elsewhere', () => {
    const dirty = `
      <script>alert(1)</script><style>body{background:url(https://evil.test/x)}</style>
      <link rel="stylesheet" href="https://evil.test/a.css"><meta http-equiv="refresh" content="0;url=https://evil.test">
      <base href="https://evil.test/"><iframe src="https://evil.test"></iframe><object data="https://evil.test/x.swf"></object>
      <embed src="https://evil.test/y"><svg><image href="https://evil.test/i.png"/></svg><math></math>
      <img src="https://evil.test/track.gif" alt="Chart"><img src="https://evil.test/t2.gif">
      <img src="data:image/png;base64,iVBORw0KGgo=" alt="ok">
      <img src="data:text/html;base64,PHNjcmlwdD4=" alt="bad data">
      <p style="background:url(https://evil.test/bg)" onclick="alert(1)" background="https://evil.test/b">Text</p>
      <a href="javascript:alert(1)">js</a><a href="java&#x09;script:alert(1)">tab</a><a href="https://example.com">fine</a>
      <a href="data:text/html,<script>alert(1)</script>">data link</a>
      <video poster="https://evil.test/p.jpg" src="https://evil.test/v.mp4"></video><audio src="https://evil.test/a.mp3"></audio>
      <picture><source srcset="https://evil.test/s.webp"></picture><input type="image" src="https://evil.test/btn.png">
      <form action="https://evil.test"><button formaction="https://evil.test">go</button></form>
      <table background="https://evil.test/t.png"><tr><td>cell</td></tr></table>
      <div srcdoc="<script>"></div><blockquote cite="https://evil.test/c">quote</blockquote>`;
    const clean = sanitizeHtml(dirty);
    expect(clean).not.toMatch(
      /<script|<style|<link|<meta|<base|<iframe|<object|<embed|<svg|<math|<video|<audio|<picture|<source|<input|<form|<button/i,
    );
    expect(clean).not.toMatch(/evil\.test|javascript:|onclick|style=|background=|srcdoc|data:text/i);
    expect(clean).toContain('[Chart]');
    expect(clean).toContain('data:image/png;base64');
    expect(clean).toContain('href="https://example.com"');
    expect(clean).toContain('Text');
    expect(clean).toContain('cell');
    // Any surviving src belongs to an embedded data: image.
    const doc = new DOMParser().parseFromString(clean, 'text/html');
    for (const el of doc.querySelectorAll('[src]')) {
      expect(el.tagName).toBe('IMG');
      expect(el.getAttribute('src')).toMatch(/^data:image\//);
    }
  });
});

// ---------- change password / permissions ----------

describe('Change PDF password and permissions', () => {
  const base: SecuritySettings = {
    currentPassword: '',
    newPassword: '',
    ownerPassword: '',
    print: 'full',
    copy: true,
    modify: 'all',
  };

  it('builds qpdf arguments', () => {
    expect(isUnrestricted(base)).toBe(true);
    // A permissions password the user typed is kept, even with every permission allowed.
    expect(isUnrestricted({ ...base, ownerPassword: 'boss' })).toBe(false);
    expect(securityArgs({ ...base, currentPassword: 'old' })).toEqual(['--password=old', '--decrypt']);
    expect(securityArgs({ ...base, newPassword: 'new1', print: 'low', copy: false, modify: 'form' }, 'OWNER')).toEqual([
      '--encrypt',
      '--user-password=new1',
      '--owner-password=OWNER',
      '--bits=256',
      '--print=low',
      '--extract=n',
      '--modify=form',
      '--',
    ]);
    expect(securityArgs({ ...base, print: 'none', ownerPassword: 'boss' })).toContain('--owner-password=boss');
    // A random owner password each time when none is given.
    const a = securityArgs({ ...base, copy: false }).find((x) => x.startsWith('--owner-password='));
    const b = securityArgs({ ...base, copy: false }).find((x) => x.startsWith('--owner-password='));
    expect(a).not.toBe(b);
    expect(a?.length).toBeGreaterThan(30);
  });

  it('changes the open password: the old one stops working, the new one opens it', async () => {
    const locked = await encryptedPdf();
    const changed = await changePdfSecurity(locked, {
      ...base,
      currentPassword: 'open-sesame',
      newPassword: 'new-pass',
    });
    expect(await isEncrypted(changed)).toBe(true);
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    await expect(
      pdfjs.getDocument({ data: changed.slice(), password: 'open-sesame', verbosity: 0 }).promise,
    ).rejects.toThrow();
    const task = pdfjs.getDocument({ data: changed.slice(), password: 'new-pass', verbosity: 0 });
    expect((await task.promise).numPages).toBe(2);
    await task.destroy();
  });

  it('removes the password when nothing is restricted', async () => {
    const open = await changePdfSecurity(await encryptedPdf(), { ...base, currentPassword: 'open-sesame' });
    expect(await isEncrypted(open)).toBe(false);
    expect((await pageTexts(open))[0]?.text).toBe('Body 1');
  });

  it('restricts permissions on an unlocked PDF without an open password', async () => {
    const out = await changePdfSecurity(await makePdf(1), { ...base, print: 'none', copy: false, modify: 'none' });
    expect(await isEncrypted(out)).toBe(true);
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjs.getDocument({ data: out.slice(), verbosity: 0 });
    const pdf = await task.promise;
    const perms = await pdf.getPermissions();
    expect(perms).not.toBeNull();
    expect(perms).not.toContain(pdfjs.PermissionFlag.PRINT);
    expect(perms).not.toContain(pdfjs.PermissionFlag.COPY);
    expect(perms).not.toContain(pdfjs.PermissionFlag.MODIFY_CONTENTS);
    await task.destroy();
  });

  it('explains wrong, missing and weak passwords, and no-op requests', async () => {
    const locked = await encryptedPdf();
    await expectEngineError(
      changePdfSecurity(locked, { ...base, currentPassword: 'nope' }),
      /current password is wrong/,
    );
    await expectEngineError(changePdfSecurity(locked, { ...base, newPassword: 'abcd' }), /needs its current password/);
    await expectEngineError(changePdfSecurity(await makePdf(1), { ...base, newPassword: 'abc' }), /at least 4/);
    await expectEngineError(
      changePdfSecurity(await makePdf(1), { ...base, newPassword: 'same1', ownerPassword: 'same1' }),
      /different/,
    );
    await expectEngineError(changePdfSecurity(await makePdf(1), base), /no password or limits/);
    await expectEngineError(changePdfSecurity(garbage, { ...base, newPassword: 'abcd' }), /Could not read/);
  });

  it('the engine names the result by what it did', async () => {
    const [secured] = await pdfPermissionsEngine.run(
      [file(await makePdf(1), 'a.pdf')],
      { newPassword: 'abcd1' },
      'pdf',
      ctx,
    );
    expect(secured?.filename).toBe('a_secured.pdf');
    const [opened] = await pdfPermissionsEngine.run(
      [file(await encryptedPdf(), 'b.pdf')],
      { currentPassword: 'open-sesame' },
      'pdf',
      ctx,
    );
    expect(opened?.filename).toBe('b_unlocked.pdf');
  });
});

// ---------- PDF Editor actions ----------

describe('PDF Editor: duplicate, reverse, odd and even', () => {
  const items = ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key }));
  const keys = (list: { key: string }[]) => list.map((i) => i.key).join('');

  it('duplicates selected pages right after themselves with new keys', () => {
    const out = duplicatePages(items, new Set(['b', 'd']), (i) => `${i.key}2`);
    expect(keys(out)).toBe('abb2cdd2e');
    expect(new Set(out.map((i) => i.key)).size).toBe(out.length);
  });

  it('reverses all pages, or only the selected ones in place', () => {
    expect(keys(reversePages(items))).toBe('edcba');
    expect(keys(reversePages(items, new Set(['a', 'c', 'e'])))).toBe('ebcda');
    expect(keys(reversePages([]))).toBe('');
  });

  it('keeps odd or even positions', () => {
    expect(keys(keepParity(items, 'odd'))).toBe('ace');
    expect(keys(keepParity(items, 'even'))).toBe('bd');
    expect(keepParity([], 'even')).toEqual([]);
  });
});

// ---------- registry ----------

describe('P2 PDF tools in the registry', () => {
  const ids = [
    'pdf-header-footer',
    'fill-pdf-form',
    'text-to-pdf',
    'html-to-pdf',
    'crop-pdf',
    'resize-pdf',
    'interleave-scans',
    'pdf-n-up',
    'redact-pdf',
    'compare-pdf',
    'change-pdf-password',
  ];

  it('are all registered in the PDF category', () => {
    for (const id of ids) expect(getToolById(id)?.category, id).toBe('pdf');
  });

  it('keep every password option secret', () => {
    for (const option of getToolById('change-pdf-password')?.options ?? []) {
      if (/password/i.test(option.id)) expect(option.secret, option.id).toBe(true);
    }
  });

  it('are found by the words people use', () => {
    const top = (q: string) =>
      searchTools(TOOLS, q)
        .slice(0, 3)
        .map((t) => t.id);
    expect(top('redact pdf')).toContain('redact-pdf');
    expect(top('crop pdf')).toContain('crop-pdf');
    expect(top('compare pdf')).toContain('compare-pdf');
    expect(top('n-up')).toContain('pdf-n-up');
    expect(top('fill form')).toContain('fill-pdf-form');
    expect(top('header footer')).toContain('pdf-header-footer');
    expect(top('duplex scan')).toContain('interleave-scans');
    expect(searchTools(TOOLS, 'merge pdf')[0]?.id).toBe('pdf-editor');
  });
});
