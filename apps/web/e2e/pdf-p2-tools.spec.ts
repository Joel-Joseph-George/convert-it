import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';

/**
 * P2 PDF tools (#89): drive the real pages, then inspect the downloaded PDF.
 * Nothing may leave the machine: every request to another host is blocked and
 * recorded, and the HTML to PDF test checks that none was even attempted.
 */

const external: string[] = [];
test.beforeEach(async ({ context }) => {
  external.length = 0;
  await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, (route) => {
    external.push(route.request().url());
    return route.abort();
  });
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

async function pdfText(bytes: Uint8Array, password?: string): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, password });
  const pdf = await task.promise;
  const pages: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    pages.push(content.items.map((i) => ('str' in i ? i.str : '')).join(' ').replace(/\s+/g, ' ').trim());
  }
  await task.destroy();
  return pages;
}

/** Pages with "<label> n" on each; page n is 400 + 10n points wide, so pages can be told apart by size. */
async function textPdf(pages: number, label = 'Body', size?: [number, number]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    doc.addPage(size ?? [400 + 10 * (i + 1), 600]).drawText(`${label} ${i + 1}`, { x: 60, y: 500, size: 14, font });
  }
  return Buffer.from(await doc.save());
}

async function expectNoSeriousA11yIssues(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 5).map((n) => n.target.join(' ')).join('\n  ')}`);
  expect(serious, serious.join('\n')).toEqual([]);
}

// ---------- PDF Editor ----------

test('PDF Editor: duplicate, reverse and keep odd pages', async ({ page }) => {
  await page.goto('/tools/pdf-editor');
  await upload(page, 'four.pdf', await textPdf(4));
  await expect(page.getByLabel('Page 4, position 4')).toBeVisible();

  await page.getByLabel('Select page 2').click();
  await page.getByRole('button', { name: 'Duplicate selected' }).click();
  await expect(page.getByText('5 pages · 1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await page.getByRole('button', { name: 'Reverse order' }).click();
  // Now 4, 3, 2, 2, 1. Keeping odd positions leaves 4, 2, 1.
  await page.getByRole('button', { name: 'Keep odd pages' }).click();
  await expect(page.getByText('3 pages', { exact: true })).toBeVisible();
  await expectNoSeriousA11yIssues(page);

  const { name, bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Save PDF' }).click());
  expect(name).toBe('four_edited.pdf');
  expect(await pdfText(bytes)).toEqual(['Body 4', 'Body 2', 'Body 1']);

  // Even positions, and reversing only a selection.
  await page.getByRole('button', { name: 'Reset' }).click();
  await page.getByRole('button', { name: 'Keep even pages' }).click();
  await page.getByRole('button', { name: 'Select all' }).click();
  await page.getByRole('button', { name: 'Reverse selected' }).click();
  const even = await downloaded(page, () => page.getByRole('button', { name: 'Save PDF' }).click());
  expect(await pdfText(even.bytes)).toEqual(['Body 4', 'Body 2']);
});

// ---------- Header & Footer ----------

test('Header & Footer: file name, page x of y and free text in their slots', async ({ page }) => {
  await page.goto('/tools/pdf-header-footer');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Header & Footer');
  await upload(page, 'minutes.pdf', await textPdf(3));
  await page.getByLabel('Header, right').fill('Draft for review');
  await page.getByLabel('Footer, left').fill('{date}');
  await page.getByLabel('Date format').selectOption('iso');
  await page.getByLabel('Leave the first page (cover) blank').check({ force: true });
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('minutes_header-footer.pdf');
  const pages = await pdfText(bytes);
  expect(pages).toHaveLength(3);
  expect(pages[0]).toBe('Body 1');
  expect(pages[1]).toContain('minutes.pdf');
  expect(pages[1]).toContain('Draft for review');
  expect(pages[1]).toContain('Page 1 of 2');
  expect(pages[2]).toContain('Page 2 of 2');
  expect(pages[2]).toMatch(/\d{4}-\d{2}-\d{2}/);
});

// ---------- Fill PDF Form ----------

async function formPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Application form', { x: 50, y: 750, size: 18, font });
  const form = doc.getForm();
  const name = form.createTextField('applicant[0].FullName[0]');
  name.addToPage(page, { x: 50, y: 680, width: 300, height: 24 });
  const agree = form.createCheckBox('agree');
  agree.addToPage(page, { x: 50, y: 640, width: 16, height: 16 });
  const country = form.createDropdown('country');
  country.addOptions(['France', 'India', 'Peru']);
  country.addToPage(page, { x: 50, y: 600, width: 200, height: 24 });
  const size = form.createRadioGroup('size');
  size.addOptionToPage('Small', page, { x: 50, y: 560, width: 16, height: 16 });
  size.addOptionToPage('Large', page, { x: 80, y: 560, width: 16, height: 16 });
  return Buffer.from(await doc.save());
}

test('Fill PDF Form: fill the fields beside the preview, then save flattened', async ({ page }) => {
  await page.goto('/tools/fill-pdf-form');
  await upload(page, 'application.pdf', await formPdf());
  await expect(page.getByRole('heading', { name: 'Fields (4)' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Page 1 with your answers' })).toBeVisible({ timeout: 20_000 });

  await page.getByLabel('FullName').fill('Ada Lovelace');
  await page.getByLabel('agree').check();
  await page.getByLabel('country').selectOption('Peru');
  await page.getByLabel('Large').check();
  await expectNoSeriousA11yIssues(page);

  const filled = await downloaded(page, () => page.getByRole('button', { name: 'Save filled PDF' }).click());
  expect(filled.name).toBe('application_filled.pdf');
  const form = (await PDFDocument.load(filled.bytes)).getForm();
  expect(form.getTextField('applicant[0].FullName[0]').getText()).toBe('Ada Lovelace');
  expect(form.getCheckBox('agree').isChecked()).toBe(true);
  expect(form.getDropdown('country').getSelected()).toEqual(['Peru']);
  expect(form.getRadioGroup('size').getSelected()).toBe('Large');

  await page.getByLabel('Flatten on save').check();
  const flat = await downloaded(page, () => page.getByRole('button', { name: 'Save filled PDF' }).click());
  expect((await PDFDocument.load(flat.bytes)).getForm().getFields()).toHaveLength(0);
  const [text] = await pdfText(flat.bytes);
  expect(text).toContain('Ada Lovelace');
  expect(text).toContain('Peru');
});

test('Fill PDF Form: a PDF without fields says so', async ({ page }) => {
  await page.goto('/tools/fill-pdf-form');
  await upload(page, 'plain.pdf', await textPdf(1));
  await expect(page.getByText('This PDF has no fillable fields')).toBeVisible();
});

// ---------- Text to PDF / HTML to PDF ----------

test('Text to PDF: lines and spacing kept, on A5, with markup shown as text', async ({ page }) => {
  await page.goto('/tools/text-to-pdf');
  const text = ['Shopping list', '', '  - apples', '  - <b>pears</b>', '', ...Array.from({ length: 80 }, (_, i) => `Line ${i + 1}`)].join('\n');
  await upload(page, 'notes.txt', Buffer.from(text), 'text/plain');
  await page.getByLabel('Paper size').selectOption('a5');
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('notes.pdf');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBeGreaterThan(1);
  expect(doc.getPage(0).getWidth()).toBeCloseTo(419.5, 0);
  const all = (await pdfText(bytes)).join(' ');
  expect(all).toContain('Shopping list');
  expect(all).toContain('<b>pears</b>');
  expect(all).toContain('Line 80');
});

test('HTML to PDF: sanitised, nothing fetched, nothing run', async ({ page }) => {
  await page.goto('/tools/html-to-pdf');
  const html = `<!doctype html><html><head><title>Quarterly report</title>
    <link rel="stylesheet" href="https://cdn.example.com/site.css">
    <script>window.__pwned = 'script';</script>
    <style>@import url(https://cdn.example.com/x.css); body { background: url(https://cdn.example.com/bg.png) }</style></head>
    <body><h1>Quarterly report</h1><p>Revenue grew <strong>12%</strong>.</p>
    <img src="https://tracker.example.com/pixel.gif" alt="Revenue chart">
    <img src="data:image/png;base64,broken" onerror="window.__pwned = 'onerror'">
    <iframe src="https://evil.example.com/"></iframe>
    <ul><li>North</li><li>South</li></ul>
    <a href="javascript:window.__pwned='link'">click</a>
    <script>document.write('INJECTED TEXT')</script></body></html>`;
  await upload(page, 'report.html', Buffer.from(html), 'text/html');
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('report.pdf');
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  expect(doc.getTitle()).toBe('Quarterly report');
  const all = (await pdfText(bytes)).join(' ');
  expect(all).toContain('Revenue grew 12%');
  expect(all).toContain('[Revenue chart]');
  expect(all).toContain('North');
  expect(all).not.toContain('INJECTED');
  expect(await page.evaluate(() => (window as unknown as { __pwned?: string }).__pwned)).toBeUndefined();
  expect(external).toEqual([]);
});

// ---------- Crop PDF ----------

/** A page with a filled box in the middle: everything outside it is white margin. */
async function boxedPdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([600, 800]);
    p.drawRectangle({ x: 150, y: 200, width: 300, height: 400, borderWidth: 2 });
    p.drawText(`Card ${i + 1}`, { x: 200, y: 400, size: 20, font });
  }
  return Buffer.from(await doc.save());
}

test('Crop PDF: detect the white margins and crop every page', async ({ page }) => {
  await page.goto('/tools/crop-pdf');
  await upload(page, 'cards.pdf', await boxedPdf(2));
  await expect(page.getByLabel(/^Crop area/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Detect white margins' }).click();
  await expect(page.getByLabel('left')).not.toHaveValue('0', { timeout: 20_000 });
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Save cropped PDF' }).click());
  expect(name).toBe('cards_cropped.pdf');
  const doc = await PDFDocument.load(bytes);
  for (const p of doc.getPages()) {
    const box = p.getCropBox();
    // The box is at 150..450 × 200..600; the crop keeps it with a small border.
    expect(box.x).toBeGreaterThan(130);
    expect(box.x).toBeLessThan(150);
    expect(box.x + box.width).toBeGreaterThan(450);
    expect(box.x + box.width).toBeLessThan(470);
    expect(box.y).toBeGreaterThan(180);
    expect(box.y + box.height).toBeLessThan(620);
  }
});

test('Crop PDF: type the trim for one page only', async ({ page }) => {
  await page.goto('/tools/crop-pdf');
  await upload(page, 'cards.pdf', await boxedPdf(2));
  await expect(page.getByLabel(/^Crop area/)).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('left').fill('25');
  await page.getByLabel('top').fill('10');
  await page.getByLabel('Pages to crop').selectOption('current');
  const { bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Save cropped PDF' }).click());
  const doc = await PDFDocument.load(bytes);
  const first = doc.getPage(0).getCropBox();
  expect(first.x).toBeCloseTo(150, 0);
  expect(first.y + first.height).toBeCloseTo(720, 0);
  expect(doc.getPage(1).getCropBox()).toEqual({ x: 0, y: 0, width: 600, height: 800 });
});

// ---------- Resize ----------

test('Resize PDF Pages: to US Letter, then with an added margin', async ({ page }) => {
  await page.goto('/tools/resize-pdf');
  await upload(page, 'mixed.pdf', await textPdf(2));
  await page.getByLabel('Paper size').selectOption('letter');
  await page.getByLabel('Orientation').selectOption('portrait');
  await expectNoSeriousA11yIssues(page);
  const letter = await convertAndDownload(page);
  expect(letter.name).toBe('mixed_letter.pdf');
  const doc = await PDFDocument.load(letter.bytes);
  expect(doc.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([
    [612, 792],
    [612, 792],
  ]);
  expect(await pdfText(letter.bytes)).toEqual(['Body 1', 'Body 2']);

  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByLabel('Change', { exact: true }).selectOption('margin');
  await page.getByLabel('Margin (mm)').fill('25.4');
  await upload(page, 'mixed.pdf', await textPdf(1));
  const margins = await convertAndDownload(page);
  expect(margins.name).toBe('mixed_margins.pdf');
  const page1 = (await PDFDocument.load(margins.bytes)).getPage(0);
  expect(page1.getWidth()).toBeCloseTo(410 + 144, 1);
  expect(page1.getHeight()).toBeCloseTo(600 + 144, 1);
});

// ---------- Merge front & back scans ----------

test('Merge Front & Back Scans: fronts and reversed backs become one PDF', async ({ page }) => {
  await page.goto('/tools/interleave-scans');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Merge Front & Back Scans');
  await page.locator('input[type=file]').first().setInputFiles([
    { name: 'fronts.pdf', mimeType: 'application/pdf', buffer: await textPdf(3, 'Front') },
    { name: 'backs.pdf', mimeType: 'application/pdf', buffer: await textPdf(3, 'Back') },
  ]);
  await expect(page.getByText('6 pages in reading order')).toBeVisible({ timeout: 20_000 });
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Download fronts_merged.pdf' }).click());
  expect(name).toBe('fronts_merged.pdf');
  expect(await pdfText(bytes)).toEqual(['Front 1', 'Back 3', 'Front 2', 'Back 2', 'Front 3', 'Back 1']);
});

// ---------- N-up ----------

test('N-up PDF: 4 pages per sheet with borders', async ({ page }) => {
  await page.goto('/tools/pdf-n-up');
  await upload(page, 'slides.pdf', await textPdf(6, 'Slide', [595, 842]));
  await page.getByLabel('Pages per sheet').selectOption('4');
  await page.getByLabel('Draw a thin border around each page').check({ force: true });
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('slides_4-up.pdf');
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(2);
  expect(doc.getPage(0).getWidth()).toBeCloseTo(595, 0);
  const sheets = await pdfText(bytes);
  expect(sheets[0]).toBe('Slide 1 Slide 2 Slide 3 Slide 4');
  expect(sheets[1]).toBe('Slide 5 Slide 6');
});

// ---------- Redact PDF ----------

async function secretPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.setTitle('Case file 7');
  const p1 = doc.addPage([600, 800]);
  p1.drawText('Public heading', { x: 60, y: 740, size: 14, font });
  // In the middle of the page, where "Add box" puts its first box.
  p1.drawText('ACCOUNT-99812', { x: 255, y: 396, size: 14, font });
  const p2 = doc.addPage([600, 800]);
  p2.drawText('Nothing secret here', { x: 60, y: 740, size: 14, font });
  return Buffer.from(await doc.save());
}

test('Redact PDF: the text under a box is really gone, other pages untouched', async ({ page }) => {
  await page.goto('/tools/redact-pdf');
  await upload(page, 'case.pdf', await secretPdf());
  await expect(page.getByText('Those pages lose their selectable, searchable text.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add box' })).toBeEnabled({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Add box' }).click();
  const box = page.getByRole('group', { name: /^Area 1/ });
  await expect(box).toBeFocused();
  // Make it wider with the keyboard, so it surely covers the account number.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  await expect(page.getByText('1 box on 1 page in all.')).toBeVisible();
  await expectNoSeriousA11yIssues(page);

  const { name, bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Save redacted PDF' }).click());
  expect(name).toBe('case_redacted.pdf');
  const pages = await pdfText(bytes);
  expect(pages).toHaveLength(2);
  // Page 1 was rebuilt as an image: no text at all, not even the parts outside the box.
  expect(pages[0]).toBe('');
  expect(pages[1]).toBe('Nothing secret here');
  // The secret is nowhere in the file's bytes, and neither is the old title.
  expect(bytes.includes(Buffer.from('ACCOUNT-99812'))).toBe(false);
  expect(bytes.includes(Buffer.from('Case file 7'))).toBe(false);
  const doc = await PDFDocument.load(bytes);
  const xobjects = doc.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'));
  expect(String(xobjects)).toMatch(/Image/);
  const size = doc.getPage(0).getSize();
  expect([size.width, size.height]).toEqual([600, 800]);
});

test('Redact PDF: draw a box with the mouse or a finger on page 2', async ({ page, isMobile }) => {
  await page.goto('/tools/redact-pdf');
  await upload(page, 'case.pdf', await secretPdf());
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Boxes on page 2' })).toBeVisible();
  const stage = page.locator('[data-stage]');
  // The stage is drawn again for page 2; wait until it has settled.
  await expect.poll(async () => (await stage.boundingBox())?.width ?? 0, { timeout: 20_000 }).toBeGreaterThan(100);
  const r = await stage.boundingBox();
  if (!r) throw new Error('no stage');
  // Over "Nothing secret here", near the top left: with a finger on phones, the mouse elsewhere.
  const from = { x: r.x + r.width * 0.05, y: r.y + r.height * 0.05 };
  const to = { x: r.x + r.width * 0.6, y: r.y + r.height * 0.1 };
  if (isMobile) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    for (let i = 1; i <= 5; i++) {
      const point = { x: from.x + ((to.x - from.x) * i) / 5, y: from.y + ((to.y - from.y) * i) / 5 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
  }
  await expect(page.getByRole('group', { name: /^Area 1/ })).toBeVisible();
  const { bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Save redacted PDF' }).click());
  const pages = await pdfText(bytes);
  expect(pages[0]).toContain('ACCOUNT-99812');
  expect(pages[1]).toBe('');
  expect(bytes.includes(Buffer.from('Nothing secret here'))).toBe(false);
});

// ---------- Compare PDFs ----------

test('Compare PDFs: changed page highlighted, text differences listed, report downloaded', async ({ page }) => {
  const original = await textPdf(2, 'Clause');
  const changedDoc = await PDFDocument.load(await textPdf(2, 'Clause'));
  const font = await changedDoc.embedFont(StandardFonts.Helvetica);
  changedDoc.getPage(1).drawText('Payment due in 30 days', { x: 60, y: 300, size: 14, font });
  const changed = Buffer.from(await changedDoc.save());

  await page.goto('/tools/compare-pdf');
  await page.getByRole('region', { name: 'Original PDF' }).locator('input[type=file]').setInputFiles({ name: 'v1.pdf', mimeType: 'application/pdf', buffer: original });
  await page.getByRole('region', { name: 'Changed PDF' }).locator('input[type=file]').setInputFiles({ name: 'v2.pdf', mimeType: 'application/pdf', buffer: changed });
  await expect(page.getByText('1 of 2 pages differ.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Text: 5 words added, 0 removed/)).toBeVisible();
  await expect(page.getByRole('img', { name: 'Differences on page 2' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Differences on page 1' })).toHaveCount(0);
  await expect(page.locator('ins').filter({ hasText: 'Payment due in 30 days' })).toBeVisible();
  await expectNoSeriousA11yIssues(page);

  const { name, bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Download differences (PDF)' }).click());
  expect(name).toBe('v1_vs_v2_differences.pdf');
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);

  await page.getByLabel('Only pages with changes').uncheck();
  await expect(page.getByText('· no changes')).toBeVisible();
});

// ---------- Change password ----------

test('Change PDF Password: add a password and block printing, then remove it again', async ({ page }) => {
  await page.goto('/tools/change-pdf-password');
  await upload(page, 'contract.pdf', await textPdf(1, 'Contract'));
  await page.getByLabel('New open password (empty: anyone can open it)').fill('s3cret-pass');
  await page.getByLabel('Printing').selectOption('none');
  await page.getByLabel('Allow copying text and images').uncheck({ force: true });
  await expectNoSeriousA11yIssues(page);
  const secured = await convertAndDownload(page);
  expect(secured.name).toBe('contract_secured.pdf');
  await expect(pdfText(secured.bytes)).rejects.toThrow();
  expect(await pdfText(secured.bytes, 's3cret-pass')).toEqual(['Contract 1']);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(secured.bytes), password: 's3cret-pass', verbosity: 0 });
  const perms = await (await task.promise).getPermissions();
  expect(perms).not.toContain(pdfjs.PermissionFlag.PRINT);
  expect(perms).not.toContain(pdfjs.PermissionFlag.COPY);
  await task.destroy();
  // The password must not end up in the page's storage.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(stored).not.toContain('s3cret-pass');

  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByLabel('New open password (empty: anyone can open it)').fill('');
  await page.getByLabel('Printing').selectOption('full');
  await page.getByLabel('Allow copying text and images').check({ force: true });
  await page.getByLabel('Current password (if it has one)').fill('wrong-one');
  await upload(page, 'contract_secured.pdf', secured.bytes);
  await page.getByRole('button', { name: 'Convert remaining files' }).click();
  await expect(page.getByText('That current password is wrong.')).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByLabel('Current password (if it has one)').fill('s3cret-pass');
  await upload(page, 'contract_secured.pdf', secured.bytes);
  const opened = await convertAndDownload(page);
  expect(opened.name).toBe('contract_secured_unlocked.pdf');
  const plain = await PDFDocument.load(opened.bytes);
  expect(plain.isEncrypted).toBe(false);
});
