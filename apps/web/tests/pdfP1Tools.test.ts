import { describe, it, expect } from 'vitest';
import { PDFDict, PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib';
import { unzipSync } from 'fflate';
import { parsePageRange, parseHexColor } from '@/features/engines/pdf/common';
import { addWatermark, type WatermarkOptions } from '@/features/engines/pdf/watermark';
import { addPageNumbers, pageLabel, type PageNumberOptions } from '@/features/engines/pdf/pageNumbers';
import { flattenForm } from '@/features/engines/pdf/flatten';
import { encodePng, extractImages } from '@/features/engines/pdf/extractImages';
import { markdownToSafeHtml } from '@/features/engines/pdf/markdownPdf';
import { pdfExtractImagesEngine, pdfWatermarkEngine } from '@/features/engines/pdf/engines';
import { decodeDataUrl, sniffImage } from '@/features/engines/logoImage';
import { withoutSecrets } from '@/features/workflows/library';
import { pdfMetadata } from '@/tools/instant/pdfMetadata';
import { getToolById, TOOLS } from '@/features/registry/tools';
import { searchTools } from '@/features/registry/search';

// ---------- helpers ----------

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('missing value');
  return value;
}

async function makePdf(pages: number, options: { size?: [number, number]; rotate?: number[] } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage(options.size ?? [600, 800]);
    page.drawText(`Body ${i + 1}`, { x: 100, y: 400, size: 12, font });
    if (options.rotate?.[i]) page.setRotation(degrees(options.rotate[i] ?? 0));
  }
  return doc.save();
}

interface TextItem {
  str: string;
  x: number;
  y: number;
}

/** Text on each page with positions, via pdf.js (what a reader sees). */
async function pageTexts(bytes: Uint8Array): Promise<{ items: TextItem[]; width: number; height: number }[]> {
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
      // Convert to viewport coordinates (after /Rotate), origin top-left.
      const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      items.push({ str: item.str, x, y });
    }
    pages.push({ items, width: viewport.width, height: viewport.height });
  }
  await task.destroy();
  return pages;
}

const file = (bytes: Uint8Array, name: string, type = 'application/pdf') => new File([bytes.slice().buffer], name, { type });
const ctx = { onProgress: () => {} };

/** A tiny JPEG header: pdf-lib only reads the size, and the extractor copies the bytes as they are. */
const FAKE_JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10, 0x00, 0x20, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11,
  0x01, 0xff, 0xd9,
]);

// ---------- shared helpers ----------

describe('page ranges and colours', () => {
  it('parses lists, ranges and open ranges', () => {
    expect(parsePageRange('', 3)).toEqual([0, 1, 2]);
    expect(parsePageRange('1-3, 5', 6)).toEqual([0, 1, 2, 4]);
    expect(parsePageRange('4-', 5)).toEqual([3, 4]);
    expect(parsePageRange('3-1, 2', 5)).toEqual([0, 1, 2]);
    expect(parsePageRange('2, 99', 3)).toEqual([1]);
  });

  it('rejects text that is not a page list, or pages that do not exist', () => {
    expect(() => parsePageRange('abc', 3)).toThrow(/isn't a page/);
    expect(() => parsePageRange('7-9', 3)).toThrow(/has 3 pages/);
  });

  it('reads hex colours', () => {
    const red = parseHexColor('#f00');
    expect([red.red, red.green, red.blue]).toEqual([1, 0, 0]);
    expect(parseHexColor('nope').red).toBeCloseTo(0.5);
  });
});


/** Where each image is painted, per page: the bottom-left corner and size in PDF points. */
async function imageDraws(bytes: Uint8Array): Promise<{ x: number; y: number; w: number; h: number }[][]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  const pdf = await task.promise;
  const pages = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const ops = await (await pdf.getPage(p)).getOperatorList();
    const draws: { x: number; y: number; w: number; h: number }[] = [];
    let matrix = [1, 0, 0, 1, 0, 0];
    const stack: number[][] = [];
    ops.fnArray.forEach((fn, i) => {
      const args = ops.argsArray[i] as number[] | undefined;
      if (fn === pdfjs.OPS.save) stack.push(matrix);
      else if (fn === pdfjs.OPS.restore) matrix = stack.pop() ?? [1, 0, 0, 1, 0, 0];
      else if (fn === pdfjs.OPS.transform && args) {
        const [a, b, c, d, e, f] = args as [number, number, number, number, number, number];
        const [m0, m1, m2, m3, m4, m5] = matrix as [number, number, number, number, number, number];
        matrix = [m0 * a + m2 * b, m1 * a + m3 * b, m0 * c + m2 * d, m1 * c + m3 * d, m0 * e + m2 * f + m4, m1 * e + m3 * f + m5];
      } else if (fn === pdfjs.OPS.paintImageXObject) {
        const [a, b, c, d, e, f] = matrix as [number, number, number, number, number, number];
        draws.push({ x: e, y: f, w: Math.hypot(a, b), h: Math.hypot(c, d) });
      }
    });
    pages.push(draws);
  }
  await task.destroy();
  return pages;
}

/** A small opaque PNG logo, 40 × 20. */
function logoPng(): Uint8Array {
  const px = new Uint8Array(40 * 20 * 3).fill(200);
  return encodePng(px, 40, 20, 3);
}

// ---------- watermark ----------

describe('Add Watermark', () => {
  const base: WatermarkOptions = { text: 'CONFIDENTIAL', fontSize: 40, opacity: 0.3, color: '#808080', angle: 45, position: 'center', pages: '' };

  it('stamps the text on every page and keeps a valid PDF', async () => {
    const out = await addWatermark(await makePdf(3), base);
    expect((await PDFDocument.load(out)).getPageCount()).toBe(3);
    const pages = await pageTexts(out);
    for (const page of pages) expect(page.items.map((i) => i.str).join(' ')).toContain('CONFIDENTIAL');
    // Opacity is set through an ExtGState.
    const states = (await PDFDocument.load(out)).getPage(0).node.Resources()?.lookup(PDFName.of('ExtGState'), PDFDict);
    const alphas = states?.values().map((ref) => states.context.lookup(ref, PDFDict).get(PDFName.of('ca'))?.toString());
    expect(alphas).toContain('0.3');
  });

  it('only stamps the chosen pages', async () => {
    const out = await addWatermark(await makePdf(5), { ...base, pages: '1-2,4' });
    const has = (await pageTexts(out)).map((p) => p.items.some((i) => i.str.includes('CONFIDENTIAL')));
    expect(has).toEqual([true, true, false, true, false]);
  });

  it('places corners and tiles the page', async () => {
    const corner = (await pageTexts(await addWatermark(await makePdf(1), { ...base, position: 'bottom-right', fontSize: 20 })))[0];
    const mark = corner?.items.find((i) => i.str === 'CONFIDENTIAL');
    expect(mark?.x).toBeGreaterThan(300);
    expect(mark?.y).toBeGreaterThan(700);

    const tiled = (await pageTexts(await addWatermark(await makePdf(1), { ...base, position: 'tiled', fontSize: 20 })))[0];
    expect(tiled?.items.filter((i) => i.str === 'CONFIDENTIAL').length).toBeGreaterThan(6);
  });

  it('reads upright on a rotated page', async () => {
    const out = await addWatermark(await makePdf(1, { rotate: [90] }), { ...base, position: 'top-left', fontSize: 20 });
    const page = (await pageTexts(out))[0];
    expect(page?.width).toBe(800);
    const mark = page?.items.find((i) => i.str === 'CONFIDENTIAL');
    expect(mark?.x).toBeLessThan(100);
    expect(mark?.y).toBeLessThan(100);
  });

  it('stamps a logo instead of text, sized to the page and kept in proportion', async () => {
    const logo = { bytes: logoPng(), kind: 'png' as const };
    const out = await addWatermark(await makePdf(2), { ...base, position: 'bottom-right', logo, logoScale: 25 });
    expect((await PDFDocument.load(out)).getPageCount()).toBe(2);
    expect((await pageTexts(out)).flatMap((p) => p.items.map((i) => i.str))).not.toContain('CONFIDENTIAL');
    const draws = await imageDraws(out);
    for (const [d, ...rest] of draws) {
      expect(rest).toHaveLength(0);
      if (!d) throw new Error('no logo drawn');
      // makePdf pages are 600 wide: 25% of the width, 2:1 like the logo, in the bottom-right corner.
      expect(d.w).toBeCloseTo(150, 0);
      expect(d.h).toBeCloseTo(75, 0);
      expect(d.x + d.w).toBeCloseTo(600 - 36, 0);
      expect(d.y).toBeCloseTo(36, 0);
    }
  });

  it('tiles a logo and only on the chosen pages', async () => {
    const logo = { bytes: logoPng(), kind: 'png' as const };
    const out = await addWatermark(await makePdf(3), { ...base, position: 'tiled', pages: '2', logo, logoScale: 15 });
    const counts = (await imageDraws(out)).map((p) => p.length);
    expect(counts[0]).toBe(0);
    expect(counts[1]).toBeGreaterThan(6);
    expect(counts[2]).toBe(0);
  });

  it('asks for a logo when Logo is picked without one', async () => {
    await expect(
      pdfWatermarkEngine.run([new File([(await makePdf(1)) as BlobPart], 'a.pdf', { type: 'application/pdf' })], { mark: 'logo', logo: '' }, 'pdf', {
        onProgress: () => {},
      }),
    ).rejects.toThrow(/Choose a logo/);
  });

  it('explains missing or unsupported text', async () => {
    await expect(addWatermark(await makePdf(1), { ...base, text: '  ' })).rejects.toThrow(/Type the watermark/);
    await expect(addWatermark(await makePdf(1), { ...base, text: '机密' })).rejects.toThrow(/Latin/);
  });

  it('runs as a batch through the engine', async () => {
    const results = await pdfWatermarkEngine.run(
      [file(await makePdf(1), 'a.pdf'), file(await makePdf(2), 'b.pdf')],
      { text: 'DRAFT', position: 'diagonal', color: 'red', opacity: 50, fontSize: 60, pages: 'all' },
      'pdf',
      ctx,
    );
    expect(results.map((r) => r.filename)).toEqual(['a_watermarked.pdf', 'b_watermarked.pdf']);
    const bytes = new Uint8Array(await must(results[1]).blob.arrayBuffer());
    expect((await pageTexts(bytes))[1]?.items.map((i) => i.str)).toContain('DRAFT');
  });

  it('keeps the original metadata (no pdf-lib Producer stamp)', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.setProducer('Original Producer');
    const out = await addWatermark(await doc.save(), base);
    expect((await PDFDocument.load(out, { updateMetadata: false })).getProducer()).toBe('Original Producer');
  });
});

// ---------- page numbers ----------

describe('Add Page Numbers', () => {
  const base: PageNumberOptions = { position: 'bottom-center', format: 'n', start: 1, fontSize: 11, margin: 28, skipFirst: false };

  it('formats labels', () => {
    expect(pageLabel('n', 3, 9)).toBe('3');
    expect(pageLabel('page-n', 3, 9)).toBe('Page 3');
    expect(pageLabel('n-of-total', 3, 9)).toBe('3 of 9');
    expect(pageLabel('page-n-of-total', 3, 9)).toBe('Page 3 of 9');
  });

  it('numbers every page at the bottom centre', async () => {
    const pages = await pageTexts(await addPageNumbers(await makePdf(3), { ...base, format: 'page-n-of-total' }));
    pages.forEach((page, i) => {
      const label = page.items.find((t) => t.str === `Page ${i + 1} of 3`);
      expect(label, `page ${i + 1}`).toBeDefined();
      expect(must(label).y).toBeGreaterThan(750);
      expect(Math.abs(must(label).x + 30 - 300)).toBeLessThan(30);
    });
  });

  it('skips the cover and starts from the chosen number', async () => {
    const pages = await pageTexts(
      await addPageNumbers(await makePdf(4), { ...base, format: 'n-of-total', skipFirst: true, start: 5, position: 'top-right' }),
    );
    expect(pages[0]?.items.some((t) => / of /.test(t.str))).toBe(false);
    expect(pages.slice(1).map((p) => p.items.find((t) => / of /.test(t.str))?.str)).toEqual(['5 of 7', '6 of 7', '7 of 7']);
    const label = must(must(pages[1]).items.find((t) => t.str === '5 of 7'));
    expect(label.x).toBeGreaterThan(500);
    expect(label.y).toBeLessThan(60);
  });

  it('puts numbers on the visible bottom of rotated pages', async () => {
    const pages = await pageTexts(await addPageNumbers(await makePdf(1, { rotate: [270] }), base));
    const label = must(must(pages[0]).items.find((t) => t.str === '1'));
    expect(must(pages[0]).height).toBe(600);
    expect(label.y).toBeGreaterThan(550);
    expect(Math.abs(label.x - 400)).toBeLessThan(20);
  });
});

// ---------- flatten ----------

describe('Flatten PDF Form', () => {
  it('turns filled fields into page content', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    const form = doc.getForm();
    const name = form.createTextField('name');
    name.setText('Ada Lovelace');
    name.addToPage(page, { x: 50, y: 700, width: 300, height: 30 });
    const agree = form.createCheckBox('agree');
    agree.addToPage(page, { x: 50, y: 650, width: 20, height: 20 });
    agree.check();

    const { bytes, fieldCount } = await flattenForm(await doc.save());
    expect(fieldCount).toBe(2);
    const flat = await PDFDocument.load(bytes);
    expect(flat.getForm().getFields()).toHaveLength(0);
    expect((await pageTexts(bytes))[0]?.items.map((i) => i.str).join(' ')).toContain('Ada Lovelace');
  });

  it('says clearly when there is no form', async () => {
    await expect(flattenForm(await makePdf(1), '"plain.pdf"')).rejects.toThrow('"plain.pdf" has no form fields');
  });

  it('explains password-protected PDFs', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R /Encrypt << /Filter /Standard >> >>\n%%EOF');
    await expect(flattenForm(bytes, '"locked.pdf"')).rejects.toThrow(/password protected|could not be read/);
  });
});

// ---------- extract images ----------

describe('Extract PDF Images', () => {
  it('writes valid PNGs', async () => {
    const png = encodePng(Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]), 2, 2, 3);
    const doc = await PDFDocument.create();
    const image = await doc.embedPng(png);
    expect([image.width, image.height]).toEqual([2, 2]);
  });

  it('copies JPEGs byte for byte and decodes other images to PNG with transparency, each once', async () => {
    const doc = await PDFDocument.create();
    const jpg = await doc.embedJpg(FAKE_JPEG);
    // RGBA PNG: stored as Flate RGB plus a soft mask.
    const rgba = new Uint8Array(3 * 2 * 4);
    for (let i = 0; i < 6; i++) rgba.set([i * 40, 100, 200, i % 2 ? 128 : 255], i * 4);
    const png = await doc.embedPng(encodePng(rgba, 3, 2, 4));
    const p1 = doc.addPage();
    p1.drawImage(jpg, { x: 0, y: 0, width: 32, height: 16 });
    p1.drawImage(png, { x: 50, y: 50, width: 30, height: 20 });
    doc.addPage().drawImage(jpg, { x: 0, y: 0, width: 32, height: 16 });

    const { images, skipped } = await extractImages(await doc.save());
    expect(skipped).toBe(0);
    expect(images.map((i) => [i.ext, i.page, i.width, i.height])).toEqual([
      ['jpg', 1, 32, 16],
      ['png', 1, 3, 2],
    ]);
    expect(Array.from(must(images[0]).data)).toEqual(Array.from(FAKE_JPEG));
    // The PNG round-trips through pdf-lib's own PNG reader with its alpha channel.
    const check = await PDFDocument.create();
    const again = await check.embedPng(must(images[1]).data);
    expect([again.width, again.height]).toEqual([3, 2]);
    expect(must(images[1]).data[25]).toBe(6); // IHDR colour type 6 = RGBA
  });

  it('zips several images, returns one image as is, and reports PDFs without images', async () => {
    const doc = await PDFDocument.create();
    const jpg = await doc.embedJpg(FAKE_JPEG);
    const png = await doc.embedPng(encodePng(new Uint8Array(4 * 4), 2, 2, 4));
    doc.addPage().drawImage(jpg, { x: 0, y: 0 });
    doc.addPage().drawImage(png, { x: 0, y: 0 });
    const both = file(await doc.save(), 'photos.pdf');

    const [zipped] = await pdfExtractImagesEngine.run([both], {}, 'images', ctx);
    expect(zipped?.filename).toBe('photos_images.zip');
    const entries = unzipSync(new Uint8Array(await must(zipped).blob.arrayBuffer()));
    expect(Object.keys(entries).sort()).toEqual(['photos_page-1_image-1.jpg', 'photos_page-2_image-2.png']);

    const one = await PDFDocument.create();
    one.addPage().drawImage(await one.embedJpg(FAKE_JPEG), { x: 0, y: 0 });
    const [single] = await pdfExtractImagesEngine.run([file(await one.save(), 'one.pdf')], {}, 'images', ctx);
    expect(single?.filename).toBe('one_page-1_image-1.jpg');
    expect(single?.mime).toBe('image/jpeg');

    await expect(pdfExtractImagesEngine.run([file(await makePdf(1), 'text.pdf')], {}, 'images', ctx)).rejects.toThrow(
      '"text.pdf" has no embedded images.',
    );
  });
});

// ---------- metadata ----------

describe('PDF Metadata', () => {
  async function described(): Promise<File> {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.addPage();
    doc.setTitle('Quarterly report');
    doc.setAuthor('Grace Hopper');
    doc.setSubject('Finance');
    doc.setKeywords(['q3, revenue']);
    doc.setCreator('Writer');
    doc.setProducer('Some Producer');
    doc.setCreationDate(new Date('2024-03-01T10:20:00Z'));
    doc.setModificationDate(new Date('2024-03-02T08:00:00Z'));
    return file(await doc.save(), 'report.pdf');
  }

  const table = (outputs: Awaited<ReturnType<typeof pdfMetadata.run>>) => {
    const t = outputs.find((o) => o.kind === 'table');
    return Object.fromEntries((t && t.kind === 'table' ? t.rows : []).map(([k, v]) => [k, v]));
  };
  const savedFile = async (outputs: Awaited<ReturnType<typeof pdfMetadata.run>>) => {
    const f = outputs.find((o) => o.kind === 'file');
    if (!f || f.kind !== 'file') throw new Error('no file');
    return { name: f.filename, bytes: new Uint8Array(await f.blob.arrayBuffer()) };
  };

  it('shows the current metadata and nothing to download until something changes', async () => {
    const outputs = await pdfMetadata.run({ text: '', files: [await described()] }, { mode: 'edit' });
    expect(table(outputs)).toMatchObject({
      Title: 'Quarterly report',
      Author: 'Grace Hopper',
      Subject: 'Finance',
      Keywords: 'q3, revenue',
      Creator: 'Writer',
      Producer: 'Some Producer',
      Created: '2024-03-01 10:20 UTC',
      Modified: '2024-03-02 08:00 UTC',
      Pages: '2',
    });
    expect(outputs.some((o) => o.kind === 'file')).toBe(false);
    expect(outputs.some((o) => o.kind === 'message')).toBe(true);
  });

  it('edits typed fields, keeps the rest, and does not stamp pdf-lib as Producer', async () => {
    const before = Date.now();
    const outputs = await pdfMetadata.run(
      { text: '', files: [await described()] },
      { mode: 'edit', title: 'Annual report', author: '', keywords: 'a, b c' },
    );
    const { name, bytes } = await savedFile(outputs);
    expect(name).toBe('report_metadata.pdf');
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(doc.getTitle()).toBe('Annual report');
    expect(doc.getAuthor()).toBe('Grace Hopper');
    expect(doc.getKeywords()).toBe('a, b c');
    expect(doc.getProducer()).toBe('Some Producer');
    expect(must(doc.getModificationDate()).getTime()).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000);
  });

  it('removes all metadata, leaving none of it in the file', async () => {
    const source = await described();
    const doc = await PDFDocument.load(await source.arrayBuffer(), { updateMetadata: false });
    // Add an XMP stream too.
    const xmp = doc.context.stream('<x:xmpmeta>Grace Hopper</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' });
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(xmp));
    const withXmp = file(await doc.save({ useObjectStreams: false }), 'report.pdf');

    const outputs = await pdfMetadata.run({ text: '', files: [withXmp] }, { mode: 'remove' });
    expect(table(outputs)['XMP metadata']).toBe('Yes');
    const { name, bytes } = await savedFile(outputs);
    expect(name).toBe('report_no-metadata.pdf');
    const clean = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(clean.getTitle()).toBeUndefined();
    expect(clean.getAuthor()).toBeUndefined();
    expect(clean.getProducer()).toBeUndefined();
    expect(clean.getCreationDate()).toBeUndefined();
    expect(clean.catalog.has(PDFName.of('Metadata'))).toBe(false);
    expect(clean.getPageCount()).toBe(2);
    // Not even orphaned objects: the author's name is gone from the bytes.
    const raw = new TextDecoder('latin1').decode(bytes);
    expect(raw).not.toContain('Grace Hopper');
    expect(raw).not.toMatch(/\/Producer|\/Author/);
  });

  it('shows nothing before a file is added', async () => {
    expect(await pdfMetadata.run({ text: '', files: [] }, {})).toEqual([]);
  });
});

// ---------- markdown ----------

describe('Markdown to PDF: safe HTML', () => {
  it('renders Markdown, tables included', () => {
    const html = markdownToSafeHtml('# Title\n\nSome **bold** text.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet x = 1;\n```');
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<table>');
    expect(html).toContain('<pre><code');
  });

  it('drops scripts, event handlers and anything loaded from the web', () => {
    const html = markdownToSafeHtml(
      'Hi <script>alert(1)</script> <img src="x" onerror="alert(2)">\n\n![Logo](https://example.com/logo.png)\n\n![dot](data:image/png;base64,iVBORw0KGgo=)\n\n<a href="javascript:alert(3)">x</a>',
    );
    expect(html).not.toMatch(/script|onerror|example\.com|javascript:/);
    expect(html).toContain('[Logo]');
    expect(html).toContain('src="data:image/png');
  });
});

// ---------- registry ----------

describe('registry entries', () => {
  it('lists each tool in the right places and finds them by search', () => {
    expect(getToolById('markdown-to-pdf')?.alsoIn).toContain('documents');
    expect(getToolById('pdf-metadata')?.instant?.input).toBe('files');
    expect(searchTools(TOOLS, 'pdf watermark').map((t) => t.id)).toContain('add-watermark');
    expect(searchTools(TOOLS, 'page numbers').map((t) => t.id)).toContain('add-page-numbers');
    expect(searchTools(TOOLS, 'flatten').map((t) => t.id)).toContain('flatten-pdf');
  });
});

describe('Logo option', () => {
  it('decodes data URLs and recognises PNG and JPEG', () => {
    const png = logoPng();
    let binary = '';
    for (const b of png) binary += String.fromCharCode(b);
    const decoded = decodeDataUrl(`data:image/png;base64,${btoa(binary)}`);
    expect(decoded?.mime).toBe('image/png');
    expect(decoded?.bytes).toEqual(png);
    expect(sniffImage(png)).toBe('png');
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('jpg');
    expect(sniffImage(new TextEncoder().encode('<svg/>'))).toBeNull();
    expect(decodeDataUrl('data:image/svg+xml,%3Csvg%2F%3E')?.bytes).toEqual(new TextEncoder().encode('<svg/>'));
    expect(decodeDataUrl('https://example.com/logo.png')).toBeNull();
  });

  it('is never kept in presets or history', () => {
    const step = { toolId: 'image-watermark', format: 'same', options: { mark: 'logo', logo: 'data:image/png;base64,AAAA', opacity: 40 } };
    expect(withoutSecrets(step).options).toEqual({ mark: 'logo', opacity: 40 });
  });
});
