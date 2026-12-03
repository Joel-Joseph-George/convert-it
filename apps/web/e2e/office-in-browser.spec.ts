import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import * as XLSX from 'xlsx';

/**
 * Word, PowerPoint and Excel to PDF, and PDF to Excel and Word, now run in the
 * browser. Each test drives the real tool page with every request off this
 * machine and every API call blocked, then checks the downloaded file.
 */

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);

/**
 * Block every request that leaves this machine and record the ones that would
 * send a file away. The app's background status checks (GET /api/health and
 * /api/limits) carry no file, so they don't count.
 */
async function blockServer(page: Page): Promise<string[]> {
  const uploads: string[] = [];
  const record = (route: import('@playwright/test').Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'GET' || !/\/api\/(health|limits)$/.test(path)) uploads.push(`${request.method()} ${request.url()}`);
    return route.abort();
  };
  await page.context().route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, record);
  await page.route('**/api/**', record);
  return uploads;
}

async function convert(page: Page, toolId: string, file: string, mimeType: string) {
  await page.goto(`/tools/${toolId}`);
  await page.locator('input[type=file]').setInputFiles({ name: file, mimeType, buffer: await readFile(fixture(file)) });
  await page.getByRole('button', { name: 'Convert remaining files' }).click();
  const button = page.getByRole('button', { name: 'Download', exact: true });
  await expect(button).toBeVisible({ timeout: 60_000 });
  const pending = page.waitForEvent('download');
  await button.click();
  const download = await pending;
  const path = await download.path();
  if (!path) throw new Error('Download missing');
  return { name: download.suggestedFilename(), bytes: await readFile(path) };
}

/** Text of every page, as a PDF reader would find it. */
async function pdfText(bytes: Buffer): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const pdf = await task.promise;
  const pages: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    pages.push(content.items.map((i) => ('str' in i ? i.str : '')).join(' '));
  }
  await task.destroy();
  return pages;
}

test('Word to PDF: pages follow the document and the text is searchable', async ({ page }) => {
  const uploads = await blockServer(page);
  const { name, bytes } = await convert(page, 'word-to-pdf', 'report.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  expect(name).toBe('report.pdf');
  const text = await pdfText(bytes);
  // The document's page break starts page 2. Fallback fonts differ between machines,
  // so the long appendix may run onto a third page; no text may be lost either way.
  expect(text.length).toBeGreaterThanOrEqual(2);
  expect(text[0]).toContain('Quarterly Report Q3 2026');
  expect(text[0]).not.toContain('Appendix');
  expect(text[1]).toContain('Appendix');
  // The appendix has 48 "Lorem ipsum" sentences: each must appear exactly once.
  expect(text.join(' ').match(/Lorem ipsum/g)?.length).toBe(48);
  expect(uploads).toEqual([]);
});

test('Word to PDF: a long document saved without page breaks is cut between lines', async ({ page }) => {
  const uploads = await blockServer(page);
  const { bytes } = await convert(page, 'word-to-pdf', 'no-page-breaks.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const text = await pdfText(bytes);
  expect(text.length).toBeGreaterThanOrEqual(4);
  const all = text.join(' ');
  // Every paragraph exactly once: nothing lost or repeated at a page cut.
  for (let n = 1; n <= 40; n++) expect(all.match(new RegExp(`Paragraph ${n}\\.`, 'g'))?.length, `Paragraph ${n}`).toBe(1);
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(text.length);
  expect(uploads).toEqual([]);
});

test('PowerPoint to PDF: one page per slide, with slide text', async ({ page }) => {
  const uploads = await blockServer(page);
  const { name, bytes } = await convert(page, 'powerpoint-to-pdf', 'deck.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  expect(name).toBe('deck.pdf');
  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getPageCount()).toBe(5);
  const { width, height } = pdf.getPage(0).getSize();
  expect(width / height).toBeCloseTo(16 / 9, 1);
  expect((await pdfText(bytes))[1]).toContain('Agenda');
  expect(uploads).toEqual([]);
});

test('Excel to PDF: every visible sheet, long sheets over several pages', async ({ page }) => {
  const uploads = await blockServer(page);
  const { name, bytes } = await convert(page, 'excel-to-pdf', 'sales.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  expect(name).toBe('sales.pdf');
  const text = await pdfText(bytes);
  expect(text.length).toBe(3);
  expect(text[0]).toContain('Region 1');
  expect(text[1]).toContain('Region 60');
  expect(text[2]).toContain('Second sheet');
  expect(uploads).toEqual([]);
});

test('PDF to Excel: a ruled table becomes rows and columns', async ({ page }) => {
  const uploads = await blockServer(page);
  const { name, bytes } = await convert(page, 'pdf-to-excel', 'sample_table.pdf', 'application/pdf');
  expect(name).toBe('sample_table.xlsx');
  const book = XLSX.read(bytes);
  const sheet = book.Sheets[book.SheetNames[0] ?? ''];
  if (!sheet) throw new Error('No sheet in the workbook');
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
  expect(rows).toEqual([
    ['Header A', 'Header B'],
    ['Data 1', 'Data 2'],
  ]);
  expect(uploads).toEqual([]);
});

test('PDF to Word: an editable document with the text', async ({ page }) => {
  const uploads = await blockServer(page);
  const { name, bytes } = await convert(page, 'pdf-to-word', 'handbook.pdf', 'application/pdf');
  expect(name).toBe('handbook.docx');
  // A .docx is a zip; the body text lives in word/document.xml.
  const { unzipSync, strFromU8 } = await import('fflate');
  const part = unzipSync(new Uint8Array(bytes))['word/document.xml'];
  if (!part) throw new Error('No document body in the .docx');
  const xml = strFromU8(part);
  expect(xml).toContain('greenhouse');
  expect(uploads).toEqual([]);
});
