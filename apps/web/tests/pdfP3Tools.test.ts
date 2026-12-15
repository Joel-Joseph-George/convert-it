import { describe, it, expect, vi } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import * as utif from 'utif2';

const UTIF = (utif as unknown as { default?: typeof utif }).default ?? utif;

// qpdf's WebAssembly is served from /vendor in the app; in tests it is read from node_modules.
const require = createRequire(import.meta.url);
vi.mock('@neslinesli93/qpdf-wasm', async (orig) => {
  const mod = (await orig()) as { default: (o: object) => Promise<unknown> };
  const wasm = path.join(path.dirname(require.resolve('@neslinesli93/qpdf-wasm')), 'qpdf.wasm');
  return { default: (o: object) => mod.default({ ...o, locateFile: () => wasm }) };
});

import { EngineError } from '@/features/engines/types';
import { pdfHeaderOffset, repairPdf } from '@/features/engines/pdf/repair';
import { addAnnotations, cleanComment, MAX_COMMENT_LENGTH, thinStroke } from '@/features/engines/pdf/annotate';
import {
  applyScanFilter,
  buildScanPdf,
  FULL_QUAD,
  isConvexQuad,
  perspectiveTransform,
  project,
  quadOutputSize,
  scanPageSize,
  warpQuad,
  type Quad,
  scanImageNames,
} from '@/features/engines/pdf/scan';
import { buildPptx, bytesToBase64, fitOnSlide, slideInches } from '@/features/engines/pdf/toPptx';
import { findMatches, indexPageText, matchBoxes, matchSnippet, normaliseQuery } from '@/features/engines/pdf/search';
import { heicHeaderSize, isHeicFile, isTiffFile } from '@/features/engines/pdf/imageInputs';
import { tiffPageSizes } from '@/features/engines/pdf/tiffPages';
import { cappedScale, MAX_PAGE_PIXELS } from '@/features/engines/pdf/renderPages';
import { getToolById } from '@/features/registry/tools';

const FIXTURES = path.join(__dirname, '../e2e/fixtures');
/** A valid 1 × 1 JPEG. */
const JPEG = Uint8Array.from(
  Buffer.from(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
    'base64',
  ),
);

async function textPdf(pages: number, rotate = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([400, 600]);
    page.drawText(`Body ${i + 1}`, { x: 60, y: 500, size: 14, font });
    if (rotate) page.setRotation(degrees(rotate));
  }
  return doc.save({ useObjectStreams: false });
}

async function pdfjsDoc(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  return { pdf: await task.promise, task };
}

async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const { pdf, task } = await pdfjsDoc(bytes);
  const out: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    out.push(content.items.map((i) => ('str' in i ? i.str : '')).join(' ').trim());
  }
  await task.destroy();
  return out;
}

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
const fromLatin1 = (text: string) => Uint8Array.from(Buffer.from(text, 'latin1'));

// ---------- Repair PDF ----------

describe('Repair PDF', () => {
  it('finds the PDF header, even after junk', () => {
    expect(pdfHeaderOffset(fromLatin1('%PDF-1.7\n'))).toBe(0);
    expect(pdfHeaderOffset(fromLatin1('junk\r\n%PDF-1.4\n'))).toBe(6);
    expect(pdfHeaderOffset(fromLatin1('hello world'))).toBe(-1);
  });

  it('rebuilds a PDF whose cross-reference table points to the wrong places', async () => {
    const good = latin1(await textPdf(3));
    // Shift every xref offset and the startxref value: readers can no longer find the objects.
    const broken = good
      .replace(/(\d{10}) 00000 n/g, (_m, off: string) => `${String(Number(off) + 7).padStart(10, '0')} 00000 n`)
      .replace(/startxref\s+(\d+)/, (_m, at: string) => `startxref\n${Number(at) + 13}`);
    const result = await repairPdf(fromLatin1(broken), 'broken.pdf');
    expect(result.pageCount).toBe(3);
    const doc = await PDFDocument.load(result.bytes, { throwOnInvalidObject: true });
    expect(doc.getPageCount()).toBe(3);
    expect(await pageTexts(result.bytes)).toEqual(['Body 1', 'Body 2', 'Body 3']);
  });

  it('recovers a PDF that was cut off before its cross-reference table', async () => {
    const good = latin1(await textPdf(2));
    const cut = good.slice(0, good.lastIndexOf('xref'));
    const result = await repairPdf(fromLatin1(cut), 'cut.pdf');
    expect(result.pageCount).toBe(2);
    expect(await pageTexts(result.bytes)).toEqual(['Body 1', 'Body 2']);
  });

  it('drops junk before the header', async () => {
    const good = await textPdf(1);
    const withJunk = new Uint8Array([...fromLatin1('GARBAGE\n'), ...good]);
    const result = await repairPdf(withJunk);
    expect(latin1(result.bytes.slice(0, 5))).toBe('%PDF-');
    expect(result.pageCount).toBe(1);
  });

  it('refuses files that are not PDFs, and hopeless ones, with plain messages', async () => {
    await expect(repairPdf(fromLatin1('just some text, no pdf here'), 'notes.pdf')).rejects.toThrow(/not a PDF/);
    await expect(repairPdf(fromLatin1('%PDF-1.7\n%%EOF\n'), 'empty.pdf')).rejects.toBeInstanceOf(EngineError);
  });

  it('asks for a password-protected PDF to be unlocked first', async () => {
    const { protectPdf } = await import('@/features/engines/pdfSecurity');
    const locked = await protectPdf(await textPdf(1), 'secret', true);
    // Breaking the table makes qpdf fall back to the rebuild, which must notice the encryption.
    const broken = latin1(locked).replace(/startxref\s+(\d+)/, 'startxref\n1');
    await expect(repairPdf(fromLatin1(broken), 'locked.pdf')).rejects.toThrow(/password/);
  });
});

// ---------- Annotate PDF ----------

describe('Annotate PDF', () => {
  it('cleans comments: no control characters, trimmed and capped', () => {
    expect(cleanComment('  hi\u0000 there\r\nline two\u0007 ')).toBe('hi there\nline two');
    expect(cleanComment('x'.repeat(MAX_COMMENT_LENGTH + 50))).toHaveLength(MAX_COMMENT_LENGTH);
    expect(cleanComment(undefined)).toBe('');
  });

  it('keeps strokes on the page and thins long ones', () => {
    expect(thinStroke([{ x: -1, y: 2 }, { x: 0.5, y: NaN }])).toEqual([
      { x: 0, y: 1 },
      { x: 0.5, y: 0 },
    ]);
    const long = Array.from({ length: 10_000 }, (_, i) => ({ x: i / 10_000, y: 0.5 }));
    const thin = thinStroke(long, 100);
    expect(thin).toHaveLength(100);
    expect(thin[0]).toEqual({ x: 0, y: 0.5 });
    expect(thin[99]?.x).toBeCloseTo(0.9999, 3);
  });

  it('saves highlights, drawings and comments as real annotations with appearances', async () => {
    const bytes = await addAnnotations(
      await textPdf(2),
      [
        { kind: 'highlight', page: 0, rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.05 }, color: '#ffd400', comment: 'Check this <b>&amp;</b>' },
        { kind: 'ink', page: 1, strokes: [[{ x: 0.2, y: 0.2 }, { x: 0.4, y: 0.3 }, { x: 0.6, y: 0.2 }]], color: '#1d4ed8', width: 3 },
        { kind: 'note', page: 1, at: { x: 0.5, y: 0.5 }, color: '#ffd400', comment: 'Sign here, please — ünïcödé ✓' },
        { kind: 'note', page: 9, at: { x: 0.5, y: 0.5 }, color: '#ffd400', comment: 'No such page' },
      ],
      'doc.pdf',
      new Date(Date.UTC(2026, 11, 15, 10, 30, 0)),
    );
    const { pdf, task } = await pdfjsDoc(bytes);
    const first = await (await pdf.getPage(1)).getAnnotations();
    const second = await (await pdf.getPage(2)).getAnnotations();
    await task.destroy();

    expect(first).toHaveLength(1);
    const hl = first[0];
    expect(hl.subtype).toBe('Highlight');
    expect(hl.contentsObj.str).toBe('Check this <b>&amp;</b>');
    // x 0.1..0.6 of 400 wide; y 0.1..0.15 from the top of 600 tall → 510..540 from the bottom.
    expect(hl.rect.map((v: number) => Math.round(v))).toEqual([40, 510, 240, 540]);
    expect(hl.hasAppearance).toBe(true);
    expect(hl.quadPoints).toBeTruthy();

    expect(second.map((a: { subtype: string }) => a.subtype)).toEqual(['Ink', 'Text']);
    const ink = second[0];
    // Three points, as x, y pairs.
    expect(ink.inkLists[0].length).toBe(6);
    expect(ink.hasAppearance).toBe(true);
    expect(second[1].contentsObj.str).toBe('Sign here, please — ünïcödé ✓');
    expect(second[1].modificationDate).toBe('D:20261215103000Z');
  });

  it('places marks on rotated pages where they were shown', async () => {
    // A 400 × 600 page turned 90°: shown 600 wide and 400 tall.
    const bytes = await addAnnotations(await textPdf(1, 90), [
      { kind: 'highlight', page: 0, rect: { x: 0, y: 0, w: 0.5, h: 0.25 }, color: '#ffd400' },
    ]);
    const { pdf, task } = await pdfjsDoc(bytes);
    const [hl] = await (await pdf.getPage(1)).getAnnotations();
    await task.destroy();
    // Turned clockwise, the page's bottom-left corner is shown top left: x 0..100, y 0..300 in page space.
    expect(hl.rect.map((v: number) => Math.round(v))).toEqual([0, 0, 100, 300]);
  });

  it('keeps the annotations a PDF already has', async () => {
    const once = await addAnnotations(await textPdf(1), [{ kind: 'note', page: 0, at: { x: 0.1, y: 0.1 }, color: '#ffd400', comment: 'one' }]);
    const twice = await addAnnotations(once, [{ kind: 'note', page: 0, at: { x: 0.3, y: 0.1 }, color: '#ffd400', comment: 'two' }]);
    const { pdf, task } = await pdfjsDoc(twice);
    const notes = await (await pdf.getPage(1)).getAnnotations();
    await task.destroy();
    expect(notes.map((n: { contentsObj: { str: string } }) => n.contentsObj.str)).toEqual(['one', 'two']);
  });
});

// ---------- Scan to PDF ----------

const square = (x: number, y: number, s: number): Quad => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];

describe('Scan to PDF', () => {
  it('finds the projective transform that maps four corners onto four others', () => {
    const from = square(0, 0, 100);
    const to: Quad = [
      { x: 10, y: 20 },
      { x: 220, y: 5 },
      { x: 260, y: 300 },
      { x: -5, y: 280 },
    ];
    const t = perspectiveTransform(from, to);
    from.forEach((p, i) => {
      const q = project(t, p);
      expect(q.x).toBeCloseTo((to[i] as { x: number }).x, 6);
      expect(q.y).toBeCloseTo((to[i] as { y: number }).y, 6);
    });
    expect(() =>
      perspectiveTransform(from, [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 2 },
        { x: 3, y: 3 },
      ]),
    ).toThrow(/one line/);
  });

  it('tells outlines that make sense from crossed or backwards ones', () => {
    expect(isConvexQuad(FULL_QUAD)).toBe(true);
    expect(isConvexQuad([{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.2 }, { x: 0.8, y: 0.9 }, { x: 0.2, y: 0.8 }])).toBe(true);
    // Top right and bottom right swapped: the edges cross.
    expect(isConvexQuad([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 0, y: 1 }])).toBe(false);
    // Anticlockwise.
    expect(isConvexQuad([{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 0 }])).toBe(false);
  });

  it('sizes the straightened page from the longer edges, within the limits', () => {
    expect(quadOutputSize([{ x: 0, y: 0 }, { x: 200, y: 10 }, { x: 190, y: 300 }, { x: 5, y: 290 }])).toEqual({ width: 200, height: 290 });
    const huge = quadOutputSize(square(0, 0, 20_000));
    expect(Math.max(huge.width, huge.height)).toBeLessThanOrEqual(3508);
    expect(huge.width * huge.height).toBeLessThanOrEqual(3508 * 2480);
  });

  it('straightens a tilted page: corners of the outline land on the corners of the picture', () => {
    // 40 × 40 picture, black everywhere except a white diamond-ish page with a red mark near its top left.
    const W = 40;
    const data = new Uint8ClampedArray(W * W * 4);
    const quad: Quad = [
      { x: 8, y: 4 },
      { x: 36, y: 8 },
      { x: 32, y: 36 },
      { x: 4, y: 32 },
    ];
    const inv = perspectiveTransform(quad, square(0, 0, 1));
    for (let y = 0; y < W; y++) {
      for (let x = 0; x < W; x++) {
        const p = project(inv, { x: x + 0.5, y: y + 0.5 });
        const inside = p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
        const red = inside && p.x < 0.3 && p.y < 0.3;
        const i = (y * W + x) * 4;
        data[i] = inside ? 255 : 0;
        data[i + 1] = inside && !red ? 255 : 0;
        data[i + 2] = inside && !red ? 255 : 0;
        data[i + 3] = 255;
      }
    }
    const out = warpQuad({ data, width: W, height: W }, quad, 20, 20);
    const at = (x: number, y: number) => Array.from(out.data.slice((y * 20 + x) * 4, (y * 20 + x) * 4 + 3));
    expect(at(2, 2)).toEqual([255, 0, 0]); // the red mark, now square in the corner
    expect(at(15, 15)).toEqual([255, 255, 255]); // page
    expect(at(10, 2)[1]).toBe(255); // right of the mark is white again
  });

  it('turns pages grey, or black and white with a threshold that follows shadows', () => {
    const px = { data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]), width: 2, height: 1 };
    applyScanFilter(px, 'gray');
    expect(Array.from(px.data)).toEqual([76, 76, 76, 255, 29, 29, 29, 255]);

    // A shadowed page: left half dim (120), right half bright (230), with dark text (40 and 100) in each.
    const W = 64;
    const data = new Uint8ClampedArray(W * W * 4);
    for (let y = 0; y < W; y++) {
      for (let x = 0; x < W; x++) {
        const text = y === 32 && x % 8 === 4;
        const v = x < 32 ? (text ? 40 : 120) : text ? 100 : 230;
        data.set([v, v, v, 255], (y * W + x) * 4);
      }
    }
    const page = { data, width: W, height: W };
    applyScanFilter(page, 'bw');
    const v = (x: number, y: number) => page.data[(y * W + x) * 4];
    expect(v(10, 10)).toBe(255); // dim paper → white
    expect(v(50, 10)).toBe(255); // bright paper → white
    expect(v(12, 32)).toBe(0); // text in the shadow → black
    expect(v(52, 32)).toBe(0); // text in the light → black
  });

  it('chooses page sizes and builds one page per picture', async () => {
    expect(scanPageSize('a4', 1000, 1400).map(Math.round)).toEqual([595, 842]);
    expect(scanPageSize('letter', 1400, 1000)).toEqual([792, 612]);
    expect(scanPageSize('fit', 1000, 500).map(Math.round)).toEqual([842, 421]);
    const bytes = await buildScanPdf(
      [
        { jpeg: JPEG, width: 1000, height: 1400 },
        { jpeg: JPEG, width: 1400, height: 1000 },
      ],
      'a4',
    );
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())])).toEqual([
      [595, 842],
      [842, 595],
    ]);
    await expect(buildScanPdf([], 'a4')).rejects.toThrow(/at least one/);
  });
});

// ---------- PDF to PowerPoint ----------

describe('PDF to PowerPoint', () => {
  it('sizes slides like the page, within PowerPoint’s limits, or 16:9 and 4:3', () => {
    expect(slideInches('page', { width: 612, height: 792 })).toEqual({ width: 8.5, height: 11 });
    expect(slideInches('wide', { width: 612, height: 792 })).toEqual({ width: 13.333, height: 7.5 });
    expect(slideInches('standard', { width: 612, height: 792 })).toEqual({ width: 10, height: 7.5 });
    const poster = slideInches('page', { width: 72 * 200, height: 72 * 100 });
    expect(poster).toEqual({ width: 56, height: 28 });
    const tiny = slideInches('page', { width: 36, height: 18 });
    expect(tiny.height).toBeGreaterThanOrEqual(1);
  });

  it('fits a page picture on the slide, centred', () => {
    expect(fitOnSlide(100, 200, { width: 10, height: 10 })).toEqual({ x: 2.5, y: 0, w: 5, h: 10 });
    expect(fitOnSlide(400, 100, { width: 8, height: 8 })).toEqual({ x: 0, y: 3, w: 8, h: 2 });
  });

  it('encodes bytes as Base64, also for large pictures', () => {
    expect(bytesToBase64(new Uint8Array([104, 105]))).toBe('aGk=');
    const big = new Uint8Array(200_000).map((_, i) => i % 256);
    expect(Buffer.from(bytesToBase64(big), 'base64').equals(Buffer.from(big))).toBe(true);
  });

  it('writes a presentation with one slide per page picture', async () => {
    const bytes = await buildPptx(
      [
        { jpeg: JPEG, width: 850, height: 1100 },
        { jpeg: JPEG, width: 1100, height: 850 },
        { jpeg: JPEG, width: 850, height: 1100 },
      ],
      { width: 8.5, height: 11 },
      'Quarterly & <report>',
    );
    const files = unzipSync(bytes);
    const slides = Object.keys(files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    expect(slides).toHaveLength(3);
    expect(Object.keys(files).filter((n) => n.startsWith('ppt/media/') && !n.endsWith('/'))).toHaveLength(3);
    const presentation = strFromU8(files['ppt/presentation.xml'] as Uint8Array);
    // 8.5 × 11 inches in EMU.
    expect(presentation).toContain('cx="7772400" cy="10058400"');
    const core = strFromU8(files['docProps/core.xml'] as Uint8Array);
    expect(core).toContain('Quarterly &amp; &lt;report&gt;');
    expect(core).not.toContain('PptxGenJS');
  });
});

// ---------- PDF Viewer search ----------

describe('PDF Viewer search', () => {
  const items = [
    { str: 'Hello', transform: [10, 0, 0, 10, 100, 700], width: 25, hasEOL: false },
    { str: ' ', transform: [10, 0, 0, 10, 125, 700], width: 3, hasEOL: false },
    { str: 'World', transform: [10, 0, 0, 10, 128, 700], width: 25, hasEOL: true },
    { str: 'Second   line HELLO', transform: [10, 0, 0, 10, 100, 680], width: 95, hasEOL: false },
  ];

  it('joins the text of a page, lower-cased, with whitespace runs as one space', () => {
    const page = indexPageText(items);
    expect(page.text).toBe('hello world second line hello');
    expect(normaliseQuery('  Hello \n World ')).toBe('hello world');
  });

  it('finds every match across pages and items, case-insensitively', () => {
    const pages = [indexPageText(items), indexPageText([]), indexPageText(items.slice(3))];
    const found = findMatches(pages, 'HELLO');
    expect(found.map((m) => m.page)).toEqual([0, 0, 2]);
    expect(findMatches(pages, 'world second')).toHaveLength(1);
    expect(findMatches(pages, '   ')).toEqual([]);
    expect(findMatches(pages, 'l', 3)).toHaveLength(3);
  });

  it('maps a match back to boxes on the page, part of an item where needed', () => {
    const page = indexPageText(items);
    // A Letter page at scale 1: flip y.
    const viewport = [1, 0, 0, -1, 0, 792];
    const size = { width: 612, height: 792 };
    const [match] = findMatches([page], 'world');
    const boxes = matchBoxes(page, match as never, viewport, size);
    expect(boxes).toHaveLength(1);
    const b = boxes[0] as { x: number; y: number; w: number; h: number };
    expect(b.x * 612).toBeCloseTo(128, 5);
    expect(b.w * 612).toBeCloseTo(25, 5);
    expect(b.y * 792).toBeCloseTo(82, 5); // baseline 700 → 92 from the top, minus the 10 pt font
    expect(b.h * 792).toBeCloseTo(10, 5);

    const second = findMatches([page], 'line')[0];
    const [part] = matchBoxes(page, second as never, viewport, size);
    // "line" is characters 9–12 of the 19 in "Second   line HELLO".
    expect((part as { x: number }).x * 612).toBeCloseTo(100 + (9 / 19) * 95, 5);
    expect(matchSnippet(page, second as never, 5)).toBe('…cond line hell…');
  });
});

// ---------- Images to PDF: HEIC and TIFF ----------

describe('HEIC and TIFF input', () => {
  it('reads the picture size a HEIC photo declares', () => {
    const heic = new Uint8Array(readFileSync(path.join(FIXTURES, 'sample.heic')));
    expect(heicHeaderSize(heic)).toEqual({ width: 64, height: 64 });
    expect(heicHeaderSize(new Uint8Array(100))).toBeNull();
  });

  it('recognises HEIC and TIFF files by name or type', () => {
    expect(isHeicFile(new File([], 'IMG_0001.HEIC'))).toBe(true);
    expect(isHeicFile(new File([], 'photo', { type: 'image/heif' }))).toBe(true);
    expect(isTiffFile(new File([], 'scan.tif'))).toBe(true);
    expect(isTiffFile(new File([], 'scan', { type: 'image/tiff' }))).toBe(true);
    expect(isTiffFile(new File([], 'scan.png'))).toBe(false);
  });

  it('lists the full-size pages of a TIFF and refuses oversized ones before decoding', () => {
    const rgba = new Uint8Array(4 * 3 * 4).fill(200);
    const tiff = UTIF.encodeImage(rgba, 4, 3);
    const ifds = UTIF.decode(tiff);
    const pages = tiffPageSizes(ifds, { maxPixels: 1000, maxPages: 5 });
    expect(pages.map((p) => [p.width, p.height])).toEqual([[4, 3]]);
    UTIF.decodeImage(tiff, pages[0]?.ifd as never);
    expect(UTIF.toRGBA8(pages[0]?.ifd as never)).toHaveLength(48);

    expect(() => tiffPageSizes(ifds, { maxPixels: 10, maxPages: 5 })).toThrow(/too large/);
    const thumbnail = { t256: [10], t257: [10], t254: [1] };
    const page = { t256: [10], t257: [10] };
    expect(tiffPageSizes([page, thumbnail, page], { maxPixels: 1000, maxPages: 5 })).toHaveLength(2);
    expect(() => tiffPageSizes([page, page, page], { maxPixels: 1000, maxPages: 2 })).toThrow(/3 pages/);
    expect(() => tiffPageSizes([{ t254: [0] }], { maxPixels: 1000, maxPages: 2 })).toThrow(/no pictures/);
  });
});

// ---------- PDF to Images and the registry ----------

describe('PDF to Images and the registry', () => {
  it('caps rendered pages at the pixel limit', () => {
    expect(cappedScale(612, 792, 2)).toBe(2);
    const poster = cappedScale(72 * 100, 72 * 100, 300 / 72);
    expect((72 * 100 * poster) ** 2).toBeLessThanOrEqual(MAX_PAGE_PIXELS * 1.0001);
  });

  it('takes several PDFs, a page range and WebP; the PDF Editor takes HEIC and TIFF', () => {
    const images = getToolById('pdf-to-images');
    expect(images?.inputs.multiple).toBe(true);
    expect(images?.outputs.map((o) => o.value)).toEqual(['png', 'jpg', 'webp']);
    expect(images?.options.map((o) => o.id)).toEqual(['dpi', 'pages', 'pageRange']);
    expect(getToolById('pdf-editor')?.inputs.extensions).toEqual(
      expect.arrayContaining(['heic', 'heif', 'tif', 'tiff']),
    );
    for (const id of ['pdf-viewer', 'annotate-pdf', 'pdf-to-powerpoint', 'repair-pdf', 'scan-to-pdf']) {
      expect(getToolById(id), id).toBeDefined();
    }
  });
});

describe('Scan to PDF: pages saved as pictures', () => {
  it('names one page plainly and numbers several so they sort', () => {
    expect(scanImageNames('scan_2026-12-15', 1)).toEqual(['scan_2026-12-15.jpg']);
    expect(scanImageNames('scan_2026-12-15', 3)).toEqual(['scan_2026-12-15_01.jpg', 'scan_2026-12-15_02.jpg', 'scan_2026-12-15_03.jpg']);
    const many = scanImageNames('s', 120);
    expect(many[0]).toBe('s_001.jpg');
    expect(many[119]).toBe('s_120.jpg');
  });
});
