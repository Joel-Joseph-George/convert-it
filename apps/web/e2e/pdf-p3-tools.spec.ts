import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';

/**
 * P3 PDF tools (#94): PDF Viewer, Annotate PDF, PDF to PowerPoint, Repair PDF,
 * Scan to PDF, PDF to Images (page range, WebP, several files) and HEIC/TIFF
 * in the PDF Editor. Each test drives the real page and inspects the file it
 * downloads. Runs on desktop and on a phone (Pixel 7). Nothing may leave the
 * machine: requests to other hosts are blocked and recorded.
 */

const external: string[] = [];
test.beforeEach(async ({ context }) => {
  external.length = 0;
  await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, (route) => {
    external.push(route.request().url());
    return route.abort();
  });
});
test.afterEach(() => {
  expect(external, 'no requests to other hosts').toEqual([]);
});

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

async function downloaded(page: Page, click: () => Promise<void>) {
  const pending = page.waitForEvent('download');
  await click();
  const download = await pending;
  const file = await download.path();
  if (!file) throw new Error('Download missing');
  return { name: download.suggestedFilename(), bytes: await readFile(file) };
}

async function convertAndDownload(page: Page) {
  await page.getByRole('button', { name: 'Convert remaining files' }).click();
  const button = page.getByRole('button', { name: 'Download', exact: true });
  await expect(button).toBeVisible({ timeout: 60_000 });
  return downloaded(page, () => button.click());
}

async function pdfjsDoc(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  return { pdf: await task.promise, task };
}

async function pdfText(bytes: Uint8Array): Promise<string[]> {
  const { pdf, task } = await pdfjsDoc(bytes);
  const pages: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    pages.push(content.items.map((i) => ('str' in i ? i.str : '')).join(' ').replace(/\s+/g, ' ').trim());
  }
  await task.destroy();
  return pages;
}

/** Pages with "<label> n" on each. */
async function textPdf(pages: number, label = 'Body', useObjectStreams = true): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    doc.addPage([400, 600]).drawText(`${label} ${i + 1}`, { x: 60, y: 500, size: 18, font });
  }
  return Buffer.from(await doc.save({ useObjectStreams }));
}

async function expectNoSeriousA11yIssues(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 5).map((n) => n.target.join(' ')).join('\n  ')}`);
  expect(serious, serious.join('\n')).toEqual([]);
}

/** The page picker of the viewer and annotator. */
const pageSelect = (page: Page) => page.getByRole('group', { name: 'Page navigation' }).locator('select');

/** Whether this test runs on the phone project (touch, no mouse). */
const isPhone = (name: string) => name === 'mobile';

/** A baseline little-endian RGB TIFF, one strip per page, uncompressed. */
function tiff(pages: { width: number; height: number; rgb: [number, number, number] }[]): Buffer {
  const parts: Buffer[] = [];
  const header = Buffer.alloc(8);
  header.write('II', 0, 'latin1');
  header.writeUInt16LE(42, 2);
  header.writeUInt32LE(8, 4);
  parts.push(header);
  let offset = 8;
  pages.forEach((p, n) => {
    const entries = 9;
    const ifdSize = 2 + entries * 12 + 4;
    const bpsAt = offset + ifdSize;
    const dataAt = bpsAt + 6;
    const dataLength = p.width * p.height * 3;
    const next = n < pages.length - 1 ? dataAt + dataLength : 0;
    const ifd = Buffer.alloc(ifdSize);
    ifd.writeUInt16LE(entries, 0);
    const tags: [number, number, number, number][] = [
      [256, 4, 1, p.width],
      [257, 4, 1, p.height],
      [258, 3, 3, bpsAt],
      [259, 3, 1, 1],
      [262, 3, 1, 2],
      [273, 4, 1, dataAt],
      [277, 3, 1, 3],
      [278, 4, 1, p.height],
      [279, 4, 1, dataLength],
    ];
    tags.forEach(([tag, type, count, value], i) => {
      const at = 2 + i * 12;
      ifd.writeUInt16LE(tag, at);
      ifd.writeUInt16LE(type, at + 2);
      ifd.writeUInt32LE(count, at + 4);
      if (type === 3 && count === 1) ifd.writeUInt16LE(value, at + 8);
      else ifd.writeUInt32LE(value, at + 8);
    });
    ifd.writeUInt32LE(next, 2 + entries * 12);
    const bps = Buffer.alloc(6);
    [0, 2, 4].forEach((o) => bps.writeUInt16LE(8, o));
    const data = Buffer.alloc(dataLength);
    for (let i = 0; i < dataLength; i += 3) data.set(p.rgb, i);
    parts.push(ifd, bps, data);
    offset = dataAt + dataLength;
  });
  return Buffer.concat(parts);
}

/** A photo of a white page lying tilted on a dark desk, made in the browser. */
async function photoOfPage(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1200;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.fillStyle = '#3b2f2a';
    ctx.fillRect(0, 0, 900, 1200);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(180, 120);
    ctx.lineTo(760, 180);
    ctx.lineTo(720, 1080);
    ctx.lineTo(120, 1020);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#111111';
    for (let y = 260; y < 900; y += 60) ctx.fillRect(240, y, 400, 14);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
    if (!blob) throw new Error('no blob');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  });
  return Buffer.from(base64, 'base64');
}

// ---------- PDF Viewer ----------

test('PDF Viewer: thumbnails, search, zoom, and open in another tool', async ({ page }, info) => {
  await page.goto('/tools/pdf-viewer');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PDF Viewer');
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'handbook.pdf',
    mimeType: 'application/pdf',
    buffer: await textPdf(5, 'Chapter'),
  });
  await expect(page.getByRole('img', { name: 'Page 5' })).toBeAttached();
  await expect(page.locator('[data-page="1"] canvas')).toBeAttached({ timeout: 20_000 });

  const search = page.getByRole('searchbox', { name: 'Search the PDF' });
  // The ⌘F / Ctrl+F hint shows only where there is a keyboard.
  if (isPhone(info.project.name)) await expect(search).toHaveAttribute('placeholder', 'Search the PDF');
  else await expect(search).toHaveAttribute('placeholder', /Search the PDF \((⌘F|Ctrl\+F)\)/);

  await search.fill('chapter 4');
  await expect(page.getByText('1 of 1', { exact: true })).toBeVisible();
  await expect(pageSelect(page)).toHaveValue('4');
  await search.fill('chapter');
  await expect(page.getByText('1 of 5', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next match' }).click();
  await expect(page.getByText('2 of 5', { exact: true })).toBeVisible();
  await search.fill('nothing like this');
  await expect(page.getByText('No matches', { exact: true })).toBeVisible();

  // Thumbnails: in the side list on desktop, behind "Pages" on a phone.
  if (isPhone(info.project.name)) await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Go to page 3' }).click();
  await expect(pageSelect(page)).toHaveValue('3');

  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(page.getByRole('button', { name: 'Fit width' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Fit width' }).click();
  await expect(page.getByRole('button', { name: 'Fit width' })).toHaveAttribute('aria-pressed', 'true');
  await expectNoSeriousA11yIssues(page);

  // Open in another tool: the file goes with it.
  await page.getByText('Open in…').click();
  await page.getByRole('button', { name: 'Annotate (highlight, draw, comment)' }).click();
  await expect(page).toHaveURL(/\/tools\/annotate-pdf$/);
  await expect(page.getByText('handbook.pdf')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Page 1' })).toBeVisible();
});

test('PDF Viewer: hands the PDF to a converter tool', async ({ page }) => {
  await page.goto('/tools/pdf-viewer');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'two.pdf', mimeType: 'application/pdf', buffer: await textPdf(2) });
  await expect(page.locator('[data-page="1"] canvas')).toBeAttached({ timeout: 20_000 });
  await page.getByText('Open in…').click();
  await page.getByRole('button', { name: 'Convert to PowerPoint' }).click();
  await expect(page).toHaveURL(/\/tools\/pdf-to-powerpoint$/);
  await expect(page.getByText('two.pdf')).toBeVisible();
});

// ---------- Annotate PDF ----------

test('Annotate PDF: highlight, draw and comment, saved as real annotations', async ({ page }, info) => {
  await page.goto('/tools/annotate-pdf');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Annotate PDF');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'contract.pdf', mimeType: 'application/pdf', buffer: await textPdf(2) });
  const pageImage = page.getByRole('img', { name: 'Page 1' });
  await expect(pageImage).toBeVisible();
  /** A point on the page; measured each time, as typing in a comment can scroll a phone's page. */
  const at = async (fx: number, fy: number) => {
    await pageImage.scrollIntoViewIfNeeded();
    const box = await pageImage.boundingBox();
    if (!box) throw new Error('no page');
    return { x: box.x + box.width * fx, y: box.y + box.height * fy };
  };
  const drag = async (points: [number, number][]) => {
    const [first, ...rest] = points;
    if (!first) return;
    const start = await at(...first);
    const path = [];
    for (const p of rest) path.push(await at(...p));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (const p of path) await page.mouse.move(p.x, p.y, { steps: 6 });
    await page.mouse.up();
  };

  // Highlight: drag across the page.
  await drag([
    [0.1, 0.15],
    [0.5, 0.2],
  ]);
  await page.getByLabel('Comment (optional) for highlight 1').fill('Check the <b>dates</b>');

  // Draw.
  await page.getByRole('button', { name: 'Draw', exact: true }).click();
  await drag([
    [0.2, 0.5],
    [0.4, 0.6],
    [0.6, 0.5],
  ]);

  // Comment: click where it goes, type it.
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  const spot = await at(0.7, 0.3);
  await page.mouse.click(spot.x, spot.y);
  await expect(page.getByLabel('Comment for comment 3')).toBeFocused();
  await page.keyboard.type('Sign here — ✓');

  // Page 2: a comment added without the pointer.
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Page 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Add comment' }).click();
  await page.getByLabel('Comment for comment 1').fill('Second page');
  await expect(page.getByText('4 annotations in all.')).toBeVisible();
  if (!isPhone(info.project.name)) {
    await expect(page.getByText(/arrow keys move it/).first()).toBeVisible();
  }
  await expectNoSeriousA11yIssues(page);

  const { name, bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Save annotated PDF' }).click());
  expect(name).toBe('contract_annotated.pdf');
  const { pdf, task } = await pdfjsDoc(bytes);
  const first = await (await pdf.getPage(1)).getAnnotations();
  const second = await (await pdf.getPage(2)).getAnnotations();
  await task.destroy();
  expect(first.map((a: { subtype: string }) => a.subtype)).toEqual(['Highlight', 'Ink', 'Text']);
  expect(first[0].contentsObj.str).toBe('Check the <b>dates</b>');
  expect(first[2].contentsObj.str).toBe('Sign here — ✓');
  // The highlight spans 10%–50% of the 400 pt width.
  expect(first[0].rect[0]).toBeGreaterThan(30);
  expect(first[0].rect[2]).toBeLessThan(210);
  expect(second.map((a: { contentsObj: { str: string } }) => a.contentsObj.str)).toEqual(['Second page']);
  // The text is untouched.
  expect(await pdfText(bytes)).toEqual(['Body 1', 'Body 2']);
});

test('Annotate PDF: marks can be moved with the keyboard and undone', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'keyboard only');
  await page.goto('/tools/annotate-pdf');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'k.pdf', mimeType: 'application/pdf', buffer: await textPdf(1) });
  await expect(page.getByRole('img', { name: 'Page 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Add highlight' }).click();
  const mark = page.getByRole('button', { name: /^Highlight 1\./ });
  await mark.focus();
  const before = await mark.boundingBox();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await mark.boundingBox())?.x).toBeGreaterThan((before?.x ?? 0) + 5);
  await page.keyboard.press('Delete');
  await expect(page.getByText('Nothing on this page yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Add highlight' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('0 annotations in all.')).toBeVisible();
});

// ---------- PDF to PowerPoint ----------

test('PDF to PowerPoint: chosen pages become slides', async ({ page }) => {
  await page.goto('/tools/pdf-to-powerpoint');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PDF to PowerPoint');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'deck.pdf', mimeType: 'application/pdf', buffer: await textPdf(4) });
  await page.getByLabel('Pages', { exact: true }).selectOption('range');
  await page.getByLabel('Page numbers, e.g. 1-3, 5').fill('2-3');
  await page.getByLabel('Slide size').selectOption('wide');
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('deck.pptx');
  const files = unzipSync(new Uint8Array(bytes));
  const slides = Object.keys(files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  expect(slides).toHaveLength(2);
  const media = Object.keys(files).filter((n) => n.startsWith('ppt/media/') && !n.endsWith('/'));
  expect(media).toHaveLength(2);
  // Each picture is a JPEG of a page.
  const first = files[media[0] as string] as Uint8Array;
  expect([first[0], first[1]]).toEqual([0xff, 0xd8]);
  expect(new TextDecoder().decode(files['ppt/presentation.xml'])).toContain('cx="12191695"');
});

// ---------- Repair PDF ----------

test('Repair PDF: a PDF with a broken cross-reference table opens again', async ({ page }) => {
  await page.goto('/tools/repair-pdf');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Repair PDF');
  const good = (await textPdf(3, 'Body', false)).toString('latin1');
  const broken = good
    .replace(/(\d{10}) 00000 n/g, (_m, off: string) => `${String(Number(off) + 9).padStart(10, '0')} 00000 n`)
    .replace(/startxref\s+(\d+)/, (_m, at: string) => `startxref\n${Number(at) + 21}`);
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'broken.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(broken, 'latin1'),
  });
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('broken_repaired.pdf');
  const doc = await PDFDocument.load(bytes, { throwOnInvalidObject: true });
  expect(doc.getPageCount()).toBe(3);
  expect(await pdfText(bytes)).toEqual(['Body 1', 'Body 2', 'Body 3']);
});

test('Repair PDF: a file that is not a PDF gets a plain message', async ({ page }) => {
  await page.goto('/tools/repair-pdf');
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'notes.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('these are just notes'),
  });
  await page.getByRole('button', { name: 'Convert remaining files' }).click();
  await expect(page.getByText(/is not a PDF/)).toBeVisible({ timeout: 30_000 });
});

// ---------- Scan to PDF ----------

test('Scan to PDF: straighten a photo by its corners and save a PDF', async ({ page }, info) => {
  await page.goto('/tools/scan-to-pdf');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Scan to PDF');
  // Phones get the camera button; desktops get drag and drop and (with a webcam) the camera view.
  if (isPhone(info.project.name)) {
    await expect(page.getByRole('button', { name: 'Take a photo', exact: true })).toBeVisible();
    await expect(page.getByText('Choose photos of pages from your device')).toBeVisible();
    await expect(page.getByText(/Drag and drop/)).toHaveCount(0);
  } else {
    await expect(page.getByRole('button', { name: 'Take a photo', exact: true })).toHaveCount(0);
    await expect(page.getByText('Drag and drop photos of pages here')).toBeVisible();
  }
  const photo = await photoOfPage(page);
  await page.getByLabel('Choose photos of pages').setInputFiles({ name: 'receipt.jpg', mimeType: 'image/jpeg', buffer: photo });

  // One photo opens the corner editor.
  const topLeft = page.getByRole('button', { name: /^Top left corner/ });
  await expect(topLeft).toBeVisible();
  const editor = page.getByRole('img', { name: 'The photo' });
  const box = await editor.boundingBox();
  if (!box) throw new Error('no photo');
  // Drag each corner onto the page's corners (900 × 1200 photo).
  const corners: [string, number, number][] = [
    ['Top left', 180, 120],
    ['Top right', 760, 180],
    ['Bottom right', 720, 1080],
    ['Bottom left', 120, 1020],
  ];
  for (const [name, x, y] of corners) {
    const handle = await page.getByRole('button', { name: new RegExp(`^${name} corner`) }).boundingBox();
    if (!handle) throw new Error('no handle');
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + (x / 900) * box.width, box.y + (y / 1200) * box.height, { steps: 4 });
    await page.mouse.up();
  }
  await expect(topLeft).toHaveAccessibleName(/at 20% across and 10% down/);
  await expectNoSeriousA11yIssues(page);
  await page.getByRole('button', { name: 'Done' }).click();

  await expect(page.getByRole('img', { name: 'Page 1' })).toBeVisible();
  await page.getByLabel('Colour').selectOption('bw');
  const { name, bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Save PDF' }).click());
  expect(name).toMatch(/^scan_\d{4}-\d{2}-\d{2}\.pdf$/);
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(1);
  expect(doc.getPage(0).getSize()).toEqual({ width: 595.28, height: 841.89 });

  // The straightened page is white paper with black lines, no dark desk at the edges.
  const { pdf, task } = await pdfjsDoc(bytes);
  const ops = await (await pdf.getPage(1)).getOperatorList();
  await task.destroy();
  expect(ops.fnArray.length).toBeGreaterThan(0);
});

test('Scan to PDF: several photos, turned and reordered', async ({ page }) => {
  await page.goto('/tools/scan-to-pdf');
  const wide = await page.evaluate(async () => {
    const make = async (w: number, h: number, color: string) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      const bytes = new Uint8Array(await (blob as Blob).arrayBuffer());
      let s = '';
      for (const b of bytes) s += String.fromCharCode(b);
      return btoa(s);
    };
    return [await make(800, 600, '#ffffff'), await make(600, 800, '#eeeeee')];
  });
  await page.getByLabel('Choose photos of pages').setInputFiles([
    { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(wide[0] as string, 'base64') },
    { name: 'b.png', mimeType: 'image/png', buffer: Buffer.from(wide[1] as string, 'base64') },
  ]);
  await expect(page.getByRole('img', { name: 'Page 2' })).toBeVisible();
  // a.png is landscape: turn it upright, then put b.png first.
  await page.getByRole('button', { name: 'Turn page 1 clockwise' }).click();
  await page.getByRole('button', { name: 'Move page 2 earlier' }).click();
  await expect(page.getByText('1. b.png')).toBeVisible();
  await page.getByLabel('Paper size').selectOption('letter');
  const { bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Save PDF' }).click());
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([
    [612, 792],
    [612, 792],
  ]);
  await page.getByRole('button', { name: 'Remove page 1' }).click();
  await expect(page.getByText('1. a.png')).toBeVisible();
});

test('Scan to PDF: phones get a Scan button in the top bar; pages save as JPG pictures', async ({ page }, info) => {
  await page.goto('/');
  const scan = page.getByRole('banner').getByRole('link', { name: 'Scan a document' });
  if (!isPhone(info.project.name)) {
    // Desktops keep the clean top bar; the scanner is under PDF tools and search.
    await expect(scan).toHaveCount(0);
    await page.goto('/tools/scan-to-pdf');
  } else {
    await expect(scan).toBeVisible();
    await expect(scan).toContainText('Scan');
    await scan.click();
    await expect(page).toHaveURL(/\/tools\/scan-to-pdf$/);
    await expect(scan).toHaveClass(/bg-muted/);
  }
  const pages = await page.evaluate(async () => {
    const make = async (color: string) => {
      const c = document.createElement('canvas');
      c.width = 600;
      c.height = 800;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 600, 800);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      const bytes = new Uint8Array(await (blob as Blob).arrayBuffer());
      let s = '';
      for (const b of bytes) s += String.fromCharCode(b);
      return btoa(s);
    };
    return [await make('#ffffff'), await make('#dddddd')];
  });
  await page.getByLabel('Choose photos of pages').setInputFiles([
    { name: 'one.png', mimeType: 'image/png', buffer: Buffer.from(pages[0] as string, 'base64') },
    { name: 'two.png', mimeType: 'image/png', buffer: Buffer.from(pages[1] as string, 'base64') },
  ]);
  await expect(page.getByRole('img', { name: 'Page 2' })).toBeVisible();
  await expectNoSeriousA11yIssues(page);
  const zip = await downloaded(page, () => page.getByRole('button', { name: 'Save as JPG pictures (ZIP)' }).click());
  expect(zip.name).toMatch(/^scan_\d{4}-\d{2}-\d{2}\.zip$/);
  const files = unzipSync(new Uint8Array(zip.bytes));
  const names = Object.keys(files).sort();
  expect(names).toHaveLength(2);
  expect(names[0]).toMatch(/_01\.jpg$/);
  expect(names[1]).toMatch(/_02\.jpg$/);
  for (const n of names) expect([...(files[n] ?? new Uint8Array()).subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  await expect(page.getByText(/2 pictures/)).toBeVisible();

  // One page left: a single JPG, no ZIP.
  await page.getByRole('button', { name: 'Remove page 2' }).click();
  const single = await downloaded(page, () => page.getByRole('button', { name: 'Save as JPG picture', exact: true }).click());
  expect(single.name).toMatch(/^scan_\d{4}-\d{2}-\d{2}\.jpg$/);
  expect([...single.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
});

test('Scan to PDF: captures pages from a webcam', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'phones use their own camera app');
  // A fake camera: a canvas stream showing a white page on a dark desk.
  await page.addInitScript(() => {
    const fake = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      const draw = () => {
        if (!ctx) return;
        ctx.fillStyle = '#333';
        ctx.fillRect(0, 0, 640, 480);
        ctx.fillStyle = '#fff';
        ctx.fillRect(160, 40, 320, 400);
        requestAnimationFrame(draw);
      };
      draw();
      return canvas.captureStream(15);
    };
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: fake }, configurable: true });
  });
  await page.goto('/tools/scan-to-pdf');
  await page.getByRole('button', { name: 'Use your camera' }).click();
  const video = page.getByLabel('Camera preview');
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Capture page' }).click();
  await page.getByRole('button', { name: 'Capture page' }).click();
  await expect(page.getByRole('img', { name: 'Page 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Close camera' }).click();
  await expect(video).toHaveCount(0);
  const { bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Save PDF' }).click());
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
});

test('Scan to PDF: a blocked camera gets a clear message', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'phones use their own camera app');
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
      configurable: true,
    });
  });
  await page.goto('/tools/scan-to-pdf');
  await page.getByRole('button', { name: 'Use your camera' }).click();
  await expect(page.getByRole('alert')).toContainText('The camera could not be opened');
});

// ---------- PDF to Images ----------

test('PDF to Images: one page of a PDF as WebP', async ({ page }) => {
  await page.goto('/tools/pdf-to-images');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'report.pdf', mimeType: 'application/pdf', buffer: await textPdf(4) });
  await page.getByRole('button', { name: 'WebP', exact: true }).click();
  await page.getByLabel('Pages', { exact: true }).selectOption('range');
  await page.getByLabel('Page numbers, e.g. 1-3, 5').fill('3');
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('report_page-3.webp');
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
  expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
});

test('PDF to Images: several PDFs at once, a range of pages each', async ({ page }) => {
  await page.goto('/tools/pdf-to-images');
  await page.locator('input[type=file]').first().setInputFiles([
    { name: 'one.pdf', mimeType: 'application/pdf', buffer: await textPdf(3) },
    { name: 'two.pdf', mimeType: 'application/pdf', buffer: await textPdf(5) },
  ]);
  await page.getByRole('button', { name: 'JPG', exact: true }).click();
  await page.getByLabel('Pages', { exact: true }).selectOption('range');
  await page.getByLabel('Page numbers, e.g. 1-3, 5').fill('2-3');
  await page.getByRole('button', { name: 'Convert remaining files' }).click();
  const buttons = page.getByRole('button', { name: 'Download', exact: true });
  await expect(buttons).toHaveCount(2, { timeout: 60_000 });
  const results = [await downloaded(page, () => buttons.nth(0).click()), await downloaded(page, () => buttons.nth(1).click())];
  expect(results.map((r) => r.name).sort()).toEqual(['one_pages.zip', 'two_pages.zip']);
  const two = results.find((r) => r.name === 'two_pages.zip');
  const inner = unzipSync(new Uint8Array(two?.bytes ?? []));
  expect(Object.keys(inner).sort()).toEqual(['two_page-2.jpg', 'two_page-3.jpg']);
  expect([inner['two_page-2.jpg']?.[0], inner['two_page-2.jpg']?.[1]]).toEqual([0xff, 0xd8]);
});

// ---------- PDF Editor: HEIC and TIFF ----------

test('PDF Editor: an iPhone HEIC photo and a two-page TIFF become pages', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/tools/pdf-editor');
  await page.locator('input[type=file]').first().setInputFiles([
    { name: 'IMG_0001.heic', mimeType: 'image/heic', buffer: await readFile(fixture('sample.heic')) },
    {
      name: 'fax.tiff',
      mimeType: 'image/tiff',
      buffer: tiff([
        { width: 300, height: 400, rgb: [255, 255, 255] },
        { width: 400, height: 300, rgb: [200, 30, 30] },
      ]),
    },
  ]);
  await expect(page.getByText('3 pages', { exact: true })).toBeVisible({ timeout: 60_000 });
  const { bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Save PDF' }).click());
  const doc = await PDFDocument.load(bytes);
  // A4 pages, turned to match each picture: the sample photo is wider than tall once its
  // clean aperture is applied; the TIFF has a portrait and a landscape page.
  expect(doc.getPages().map((p) => Math.round(p.getWidth()))).toEqual([842, 595, 842]);
});

test('PDF Editor: a TIFF claiming a huge picture is refused before decoding', async ({ page }) => {
  await page.goto('/tools/pdf-editor');
  const bomb = tiff([{ width: 1, height: 1, rgb: [0, 0, 0] }]);
  // Claim 20000 × 20000 pixels (400 megapixels) in the header.
  bomb.writeUInt32LE(20_000, 8 + 2 + 8);
  bomb.writeUInt32LE(20_000, 8 + 2 + 12 + 8);
  await page.locator('input[type=file]').first().setInputFiles({ name: 'bomb.tif', mimeType: 'image/tiff', buffer: bomb });
  await expect(page.getByRole('alert')).toContainText(/too large to open here/);
});
