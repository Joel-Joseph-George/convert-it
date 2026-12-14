import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';

/**
 * EPUB Converter and Markdown to EPUB (#35): drive the real pages and inspect
 * the downloaded files. Nothing may leave the machine.
 */

test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, (route) => route.abort());
});

async function downloaded(page: Page, click: () => Promise<void>) {
  const pending = page.waitForEvent('download');
  await click();
  const download = await pending;
  const path = await download.path();
  if (!path) throw new Error('Download missing');
  return { name: download.suggestedFilename(), bytes: await readFile(path) };
}

async function convertAndDownload(page: Page) {
  await page.getByRole('button', { name: 'Convert remaining files' }).click();
  const button = page.getByRole('button', { name: 'Download', exact: true });
  await expect(button).toBeVisible({ timeout: 60_000 });
  return downloaded(page, () => button.click());
}

async function expectNoSeriousA11yIssues(page: Page) {
  // Let colour transitions (e.g. a format button just pressed) finish, or axe measures a half-faded colour.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id);
  expect(serious).toEqual([]);
}

/** A two-chapter book with a cover picture, like a small public-domain EPUB. */
function book(): Buffer {
  // 1×1 PNG.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const chapter = (body: string) =>
    strToU8(`<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head><body>${body}</body></html>`);
  return Buffer.from(
    zipSync({
      mimetype: [strToU8('application/epub+zip'), { level: 0 }],
      'META-INF/container.xml': strToU8(
        '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      ),
      'OEBPS/content.opf': strToU8(`<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>A Short Voyage</dc:title><dc:creator>J. Sailor</dc:creator></metadata>
  <manifest>
    <item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="two.xhtml" media-type="application/xhtml+xml"/>
    <item id="p" href="cover.png" media-type="image/png"/>
  </manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/></spine>
</package>`),
      'OEBPS/one.xhtml': chapter('<h1>Departure</h1><img src="cover.png" alt="The ship"/><p>We left the harbour at dawn.</p>'),
      'OEBPS/two.xhtml': chapter('<h1>Arrival</h1><p>The island rose out of the fog.</p>'),
      'OEBPS/cover.png': new Uint8Array(png),
    }),
  );
}

async function openBook(page: Page, format: 'Markdown' | 'HTML' | 'PDF') {
  await page.goto('/tools/epub-converter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('EPUB Converter');
  await page.getByRole('button', { name: format, exact: true }).click();
  await page.locator('input[type=file]').first().setInputFiles({ name: 'voyage.epub', mimeType: 'application/epub+zip', buffer: book() });
}

test('EPUB to HTML: one page, chapters in order, picture embedded', async ({ page }) => {
  await openBook(page, 'HTML');
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('voyage.html');
  const html = bytes.toString();
  expect(html).toContain('<title>A Short Voyage</title>');
  expect(html.indexOf('Departure')).toBeLessThan(html.indexOf('Arrival'));
  expect(html).toMatch(/<img[^>]+src="data:image\/png;base64,/);
});

test('EPUB to Markdown: a ZIP with the .md and its images folder', async ({ page }) => {
  await openBook(page, 'Markdown');
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('voyage_markdown.zip');
  const files = unzipSync(new Uint8Array(bytes));
  const md = new TextDecoder().decode(files['voyage.md']);
  expect(md).toContain('# A Short Voyage');
  expect(md).toContain('# Departure');
  expect(md).toContain('![The ship](images/001-cover.png)');
  expect(files['images/001-cover.png']?.length).toBeGreaterThan(20);
});

test('EPUB to PDF: typeset pages with the book title', async ({ page }) => {
  await openBook(page, 'PDF');
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('voyage.pdf');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getTitle()).toBe('A Short Voyage');
  expect(doc.getAuthor()).toBe('J. Sailor');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const text = (await (await pdf.getPage(1)).getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join(' ');
  expect(text).toContain('Departure');
  expect(text).toContain('harbour');
});

test('Markdown to EPUB: an e-book that the EPUB Converter reads back', async ({ page }) => {
  await page.goto('/tools/markdown-to-epub');
  await page.getByLabel('Author', { exact: true }).fill('Me');
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'notes.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# Part one\n\nHello **there**.\n\n# Part two\n\nGoodbye.'),
  });
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('notes.epub');
  const files = unzipSync(new Uint8Array(bytes));
  expect(Object.keys(files)[0]).toBe('mimetype');
  const opf = new TextDecoder().decode(files['OEBPS/content.opf']);
  expect(opf).toContain('<dc:title>Part one</dc:title>');
  expect(opf).toContain('<dc:creator>Me</dc:creator>');
  expect(new TextDecoder().decode(files['OEBPS/chapter2.xhtml'])).toContain('Goodbye.');
});
