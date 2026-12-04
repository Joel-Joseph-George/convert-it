import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';

/**
 * Add Watermark, Add Page Numbers, Flatten PDF Form, PDF Metadata, Extract PDF
 * Images and Markdown to PDF (#65): drive the real UI, then inspect the file
 * that was downloaded. Nothing may leave the machine.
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

async function upload(page: Page, name: string, buffer: Buffer, mimeType = 'application/pdf') {
  await page.locator('input[type=file]').first().setInputFiles({ name, mimeType, buffer });
}

async function pdfText(bytes: Uint8Array): Promise<string[]> {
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

async function textPdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) doc.addPage([595, 842]).drawText(`Body text ${i + 1}`, { x: 72, y: 700, size: 14, font });
  return Buffer.from(await doc.save());
}

async function expectNoSeriousA11yIssues(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 5).map((n) => n.target.join(' ')).join('\n  ')}`);
  expect(serious, serious.join('\n')).toEqual([]);
}

/** A solid red PNG logo, drawn in the page. */
async function redLogo(page: Page, width = 100, height = 50): Promise<Buffer> {
  const b64 = await page.evaluate(
    async ({ width, height }) => {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(0, 0, width, height);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      if (!blob) throw new Error('no blob');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin);
    },
    { width, height },
  );
  return Buffer.from(b64, 'base64');
}

test('Add Watermark: text on the chosen pages', async ({ page }) => {
  await page.goto('/tools/add-watermark');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Add Watermark');
  await upload(page, 'contract.pdf', await textPdf(3));
  await page.getByLabel('Watermark text').fill('DRAFT COPY');
  await page.getByLabel('Position').selectOption('tiled');
  await page.getByLabel('Pages', { exact: true }).selectOption('range');
  await page.getByLabel('Page numbers, e.g. 1-3, 5').fill('1, 3');
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('contract_watermarked.pdf');
  const pages = await pdfText(bytes);
  expect(pages).toHaveLength(3);
  expect(pages[0]).toContain('DRAFT COPY');
  expect(pages[1]).not.toContain('DRAFT COPY');
  expect(pages[2]).toContain('DRAFT COPY');
});

test('Add Watermark: a logo on every page', async ({ page }) => {
  await page.goto('/tools/add-watermark');
  await upload(page, 'deck.pdf', await textPdf(2));
  await page.getByLabel('Watermark type').selectOption('logo');
  await page.getByLabel('Logo image').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await redLogo(page) });
  await expect(page.getByRole('img', { name: 'Chosen logo' })).toBeVisible();
  await page.getByLabel('Position').selectOption('center');
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('deck_watermarked.pdf');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(2);
  for (const p of doc.getPages()) {
    const xobjects = p.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    expect(xobjects?.keys().map((k) => k.asString()).join(' ') ?? '').toMatch(/Image/);
  }
  expect((await pdfText(bytes)).join(' ')).not.toContain('CONFIDENTIAL');
});

test('Add Page Numbers: "Page 1 of N", skipping the cover', async ({ page }) => {
  await page.goto('/tools/add-page-numbers');
  await upload(page, 'handbook.pdf', await readFile('e2e/fixtures/handbook.pdf'));
  await page.getByLabel('Format').selectOption('page-n-of-total');
  await page.getByLabel('Skip the first page (cover)').check({ force: true });
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('handbook_numbered.pdf');
  const pages = await pdfText(bytes);
  const count = pages.length;
  expect(count).toBeGreaterThan(1);
  expect(pages[0]).not.toMatch(/Page \d+ of \d+/);
  expect(pages[1]).toContain(`Page 1 of ${count - 1}`);
  expect(pages[count - 1]).toContain(`Page ${count - 1} of ${count - 1}`);
});

test('Flatten PDF Form: fields become content, and a PDF without a form says so', async ({ page }) => {
  const doc = await PDFDocument.create();
  const p = doc.addPage([595, 842]);
  const field = doc.getForm().createTextField('name');
  field.setText('Ada Lovelace');
  field.addToPage(p, { x: 72, y: 700, width: 300, height: 28 });
  await page.goto('/tools/flatten-pdf');
  await upload(page, 'form.pdf', Buffer.from(await doc.save()));
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('form_flattened.pdf');
  expect((await PDFDocument.load(bytes)).getForm().getFields()).toHaveLength(0);
  expect((await pdfText(bytes))[0]).toContain('Ada Lovelace');

  await page.getByRole('button', { name: 'Clear all' }).click();
  await upload(page, 'plain.pdf', await textPdf(1));
  await page.getByRole('button', { name: 'Convert remaining files' }).click();
  await expect(page.getByText('"plain.pdf" has no form fields')).toBeVisible({ timeout: 30_000 });
});

test('PDF Metadata: view, edit and remove', async ({ page }) => {
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.setTitle('Old title');
  doc.setAuthor('Grace Hopper');
  doc.setProducer('Some Producer');
  const input = Buffer.from(await doc.save());

  await page.goto('/tools/pdf-metadata');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PDF Metadata');
  await upload(page, 'report.pdf', input);
  const current = page.getByRole('region', { name: 'Current metadata' });
  await expect(current).toContainText('Old title');
  await expect(current).toContainText('Grace Hopper');
  await expect(page.getByText('Type new values in the fields')).toBeVisible();

  await page.getByLabel('New title').fill('New title');
  await expect(page.getByText('report_metadata.pdf')).toBeVisible();
  await expectNoSeriousA11yIssues(page);
  const edited = await downloaded(page, () => page.getByRole('button', { name: 'Download report_metadata.pdf' }).click());
  expect(edited.name).toBe('report_metadata.pdf');
  const editedDoc = await PDFDocument.load(edited.bytes, { updateMetadata: false });
  expect(editedDoc.getTitle()).toBe('New title');
  expect(editedDoc.getAuthor()).toBe('Grace Hopper');
  expect(editedDoc.getProducer()).toBe('Some Producer');

  await page.getByLabel('Action', { exact: true }).selectOption('remove');
  await expect(page.getByText('All metadata removed')).toBeVisible();
  const removed = await downloaded(page, () => page.getByRole('button', { name: 'Download report_no-metadata.pdf' }).click());
  expect(removed.name).toBe('report_no-metadata.pdf');
  const clean = await PDFDocument.load(removed.bytes, { updateMetadata: false });
  expect(clean.getTitle()).toBeUndefined();
  expect(clean.getAuthor()).toBeUndefined();
  expect(clean.getProducer()).toBeUndefined();
});

test('Extract PDF Images: JPEGs come out unchanged, in a ZIP', async ({ page }) => {
  const jpegs = await page.evaluate(async () => {
    const out: string[] = [];
    for (const colour of ['#c62828', '#1565c0']) {
      const canvas = document.createElement('canvas');
      canvas.width = 120;
      canvas.height = 80;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, 120, 80);
      const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b ?? new Blob()), 'image/jpeg', 0.9));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      bytes.forEach((b) => (binary += String.fromCharCode(b)));
      out.push(btoa(binary));
    }
    return out;
  });
  const images = jpegs.map((b) => Buffer.from(b, 'base64'));
  const doc = await PDFDocument.create();
  for (const jpeg of images) {
    // A fresh copy: small Buffers share a pooled ArrayBuffer, which pdf-lib reads from offset 0.
    const image = await doc.embedJpg(new Uint8Array(jpeg));
    doc.addPage([300, 300]).drawImage(image, { x: 10, y: 10, width: 120, height: 80 });
  }
  expect(images.every((b) => b[0] === 0xff && b[1] === 0xd8)).toBe(true);
  await page.goto('/tools/extract-pdf-images');
  await upload(page, 'photos.pdf', Buffer.from(await doc.save()));
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('photos_images.zip');
  const entries = unzipSync(new Uint8Array(bytes));
  expect(Object.keys(entries).sort()).toEqual(['photos_page-1_image-1.jpg', 'photos_page-2_image-2.jpg']);
  expect(Buffer.from(entries['photos_page-1_image-1.jpg'] ?? []).equals(images[0] ?? Buffer.alloc(0))).toBe(true);
});

test('Markdown to PDF: typeset pages with selectable text', async ({ page }) => {
  const paragraphs = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} has enough words to wrap across the line on the page.`).join('\n\n');
  const markdown = `# Project Handbook\n\nWelcome to the **handbook**.\n\n- First item\n- Second item\n\n| Name | Role |\n|------|------|\n| Ada | Engineer |\n\n\`\`\`\nconst answer = 42;\n\`\`\`\n\n![remote](https://example.com/x.png)\n\n${paragraphs}\n\n## The End\n\nFinal words.`;
  await page.goto('/tools/markdown-to-pdf');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Markdown to PDF');
  await upload(page, 'handbook.md', Buffer.from(markdown), 'text/markdown');
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('handbook.pdf');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBeGreaterThan(1);
  expect(doc.getTitle()).toBe('Project Handbook');
  const { width, height } = doc.getPage(0).getSize();
  expect(Math.round(width)).toBe(596);
  expect(Math.round(height)).toBe(842);
  const text = (await pdfText(bytes)).join(' ');
  for (const words of ['Project Handbook', 'handbook', 'Second item', 'Engineer', 'answer', 'Paragraph 40', 'Final words.']) {
    expect(text).toContain(words);
  }
  // Every paragraph appears exactly once: no lines lost or doubled at page breaks.
  for (let i = 1; i <= 40; i++) expect(text.split(`Paragraph ${i} has`).length - 1, `paragraph ${i}`).toBe(1);
});
