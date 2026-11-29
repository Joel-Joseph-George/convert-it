import { describe, it, expect } from 'vitest';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import {
  buildPdf,
  splitPages,
  type EditorPage,
  type EditorSource,
} from '@/tools/pdf-pages/pdfPages';
import { getToolById, TOOL_REDIRECTS, TOOLS } from '@/features/registry/tools';
import { pickToolForFiles } from '@/features/share/shareInbox';
import { searchTools } from '@/features/registry/search';

// 1×1 PNG
const PNG_1PX = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
  (c) => c.charCodeAt(0)
);

/** A PDF whose pages are `width` wide (so tests can tell them apart). */
async function pdfFile(name: string, widths: number[], rotations: number[] = []): Promise<File> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  widths.forEach((w, i) => {
    const page = doc.addPage([w, 400]);
    page.drawText(`Page ${i + 1}`, { x: 20, y: 20, font });
    if (rotations[i]) page.setRotation(degrees(rotations[i] ?? 0));
  });
  return new File([(await doc.save()).slice().buffer], name, { type: 'application/pdf' });
}

const pdf = (id: string, file: File): EditorSource => ({ id, file, kind: 'pdf' });
const page = (sourceId: string, index: number, rotation = 0): EditorPage => ({ sourceId, index, rotation });

async function widthsOf(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => p.getWidth());
}

describe('PDF Editor: building documents', () => {
  it('merges several PDFs and images in the chosen order', async () => {
    const a = pdf('a', await pdfFile('a.pdf', [100, 110]));
    const b = pdf('b', await pdfFile('b.pdf', [200, 210, 220]));
    const img: EditorSource = { id: 'img', file: new File([PNG_1PX], 'dot.png', { type: 'image/png' }), kind: 'image' };
    const out = await buildPdf(
      [a, b, img],
      [page('b', 2), page('a', 0), page('img', 0), page('b', 0), page('a', 1)],
      'original'
    );
    expect(await widthsOf(out)).toEqual([220, 100, 1, 200, 110]);
  });

  it('keeps only the pages given (delete, extract selected)', async () => {
    const a = pdf('a', await pdfFile('a.pdf', [100, 110, 120, 130]));
    expect(await widthsOf(await buildPdf([a], [page('a', 1), page('a', 3)]))).toEqual([110, 130]);
  });

  it('adds rotation on top of a page’s existing rotation', async () => {
    const a = pdf('a', await pdfFile('a.pdf', [100, 100], [270, 0]));
    const doc = await PDFDocument.load(await buildPdf([a], [page('a', 0, 180), page('a', 1, 90)]));
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([90, 90]);
  });

  it('copies shared resources of a source once, not once per page', async () => {
    const a = pdf('a', await pdfFile('a.pdf', Array(12).fill(100)));
    const all = await buildPdf([a], Array.from({ length: 12 }, (_, i) => page('a', i)));
    // Rebuilding the whole file should not grow it much (one font, not twelve).
    expect(all.byteLength).toBeLessThan(a.file.size * 1.5);
  });

  it('fits images on A4 by default and keeps their size when asked', async () => {
    const img: EditorSource = { id: 'img', file: new File([PNG_1PX], 'dot.png', { type: 'image/png' }), kind: 'image' };
    const a4 = (await PDFDocument.load(await buildPdf([img], [page('img', 0)]))).getPage(0);
    expect([Math.round(a4.getWidth()), Math.round(a4.getHeight())]).toEqual([595, 842]);
    expect(await widthsOf(await buildPdf([img], [page('img', 0)], 'original'))).toEqual([1]);
  });

  it('splits into one PDF per page, with rotations applied', async () => {
    const a = pdf('a', await pdfFile('a.pdf', [100, 110, 120]));
    const parts = await splitPages([a], [page('a', 2, 90), page('a', 0)]);
    expect(parts).toHaveLength(2);
    const first = await PDFDocument.load(parts[0] as Uint8Array);
    expect(first.getPageCount()).toBe(1);
    expect(first.getPage(0).getWidth()).toBe(120);
    expect(first.getPage(0).getRotation().angle).toBe(90);
    expect(await widthsOf(parts[1] as Uint8Array)).toEqual([100]);
  });

  it('refuses to save with no pages or a missing file', async () => {
    const a = pdf('a', await pdfFile('a.pdf', [100]));
    await expect(buildPdf([a], [])).rejects.toThrow(/at least one/);
    await expect(buildPdf([a], [page('gone', 0)])).rejects.toThrow(/removed/);
  });

  it('explains password-protected files instead of failing silently', async () => {
    const bogus = new File([new TextEncoder().encode('%PDF-1.7\n/Encrypt 1 0 R\n')], 'x.pdf');
    await expect(buildPdf([pdf('x', bogus)], [page('x', 0)])).rejects.toThrow();
  });
});

describe('PDF Editor: registry, links and search', () => {
  it('replaces the six page tools, whose old links redirect to the editor', () => {
    expect(getToolById('pdf-editor')).toBeDefined();
    for (const old of ['merge-pdf', 'split-pdf', 'rotate-pdf', 'remove-pdf-pages', 'organize-pdf', 'images-to-pdf']) {
      expect(getToolById(old), old).toBeUndefined();
      expect(TOOL_REDIRECTS[old]).toBe('pdf-editor');
    }
    for (const target of Object.values(TOOL_REDIRECTS)) expect(getToolById(target)).toBeDefined();
  });

  it('is what people find when they search for the old tools', () => {
    for (const query of ['merge pdf', 'split pdf', 'rotate pdf', 'jpg to pdf', 'delete pages', 'combine']) {
      expect(searchTools(TOOLS, query)[0]?.id, query).toBe('pdf-editor');
    }
  });

  it('opens shared PDFs', () => {
    expect(pickToolForFiles([new File(['x'], 'a.pdf')])?.id).toBe('pdf-editor');
  });
});
