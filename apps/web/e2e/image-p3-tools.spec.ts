import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as UTIFModule from 'utif2';

// utif2 is CommonJS: Node puts its exports on `default`.
const UTIF = (UTIFModule as unknown as { default?: typeof UTIFModule }).default ?? UTIFModule;

/**
 * P3 image tools (#94): Photo filters, Add text to image, Screenshot
 * beautifier, Image extender (#120) and the Image Converter's new formats.
 * Runs on desktop Chrome and on the Pixel 7 ("mobile") project.
 */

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
  const button = page.getByRole('button', { name: 'Download', exact: true }).first();
  await expect(button).toBeVisible({ timeout: 90_000 });
  return downloaded(page, () => button.click());
}

async function noSeriousA11yIssues(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.help} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(serious, serious.join('\n')).toEqual([]);
}

/**
 * A picture drawn in the page: 'red' / 'blue' solid, or 'split' (left 60% red,
 * right 40% blue, a white stripe along the top).
 */
async function drawn(page: Page, width: number, height: number, kind: string, mime = 'image/png'): Promise<Buffer> {
  const b64 = await page.evaluate(
    async ({ width, height, kind, mime }) => {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      if (kind === 'split') {
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(0, 0, width * 0.6, height);
        ctx.fillStyle = '#0000ff';
        ctx.fillRect(width * 0.6, 0, width, height);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, Math.round(height * 0.05));
      } else {
        ctx.fillStyle = kind === 'red' ? '#ff0000' : '#0000ff';
        ctx.fillRect(0, 0, width, height);
      }
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, mime, 0.95));
      if (!blob) throw new Error('no blob');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin);
    },
    { width, height, kind, mime },
  );
  return Buffer.from(b64, 'base64');
}

/** Decode an image in the page: its size and the RGBA at the given points. */
async function inspect(page: Page, bytes: Buffer | Uint8Array, mime: string, points: [number, number][] = []) {
  return page.evaluate(
    async ({ b64, mime, points }) => {
      const arr = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([arr], { type: mime }));
      const c = document.createElement('canvas');
      c.width = bitmap.width;
      c.height = bitmap.height;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(bitmap, 0, 0);
      const px = points.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data));
      return { width: bitmap.width, height: bitmap.height, px };
    },
    { b64: Buffer.from(bytes).toString('base64'), mime, points },
  );
}

const fileInput = (page: Page) => page.locator('input[type=file]').first();
const near = (a: number[] | undefined, b: number[], tolerance = 40) =>
  Boolean(a) && b.every((v, i) => Math.abs((a?.[i] ?? -999) - v) <= tolerance);

/** The live preview has drawn something. */
async function previewDrawn(page: Page, name: string) {
  const preview = page.getByTestId('live-preview');
  await expect(preview.getByRole('img', { name: `${name} with the current settings` })).toBeVisible({ timeout: 30_000 });
  return preview;
}

test('Photo filters: live preview, black and white, darker, every photo', async ({ page }) => {
  await page.goto('/tools/photo-filters');
  await fileInput(page).setInputFiles([
    { name: 'one.png', mimeType: 'image/png', buffer: await drawn(page, 400, 300, 'red') },
    { name: 'two.png', mimeType: 'image/png', buffer: await drawn(page, 200, 100, 'blue') },
  ]);
  const preview = await previewDrawn(page, 'one.png');
  await expect(preview).toContainText('the same settings apply to all 2 images');
  await page.getByLabel('Effect').selectOption('grayscale');
  await page.getByLabel('Brightness').fill('-50');
  await noSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('one_filtered.png');
  const out = await inspect(page, bytes, 'image/png', [[10, 10]]);
  expect([out.width, out.height]).toEqual([400, 300]);
  const [r, g, b] = out.px[0] ?? [];
  expect(r).toBe(g);
  expect(g).toBe(b);
  // Red at half brightness (128), then its luma: 27.
  expect(r).toBeGreaterThanOrEqual(25);
  expect(r).toBeLessThanOrEqual(30);
});

test('Add text to image: a caption in a box at the bottom', async ({ page }) => {
  await page.goto('/tools/image-caption');
  await fileInput(page).setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: await drawn(page, 800, 600, 'blue') });
  await previewDrawn(page, 'photo.png');
  await page.getByLabel('Text', { exact: true }).fill('Hello from the beach');
  await page.getByLabel('Box behind the text').selectOption('black');
  await page.getByLabel('Outline').selectOption('thin');
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  await noSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('photo_caption.png');
  // The box spans the middle of the bottom band; the top is untouched.
  const out = await inspect(page, bytes, 'image/png', [[400, 20], [400, 560]]);
  expect([out.width, out.height]).toEqual([800, 600]);
  expect(near(out.px[0], [0, 0, 255, 255], 2)).toBe(true);
  expect(near(out.px[1], [0, 0, 255, 255], 60)).toBe(false);

  // Empty text is refused with a clear message.
  await page.goto('/tools/image-caption');
  await fileInput(page).setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: await drawn(page, 80, 60, 'blue') });
  await page.getByLabel('Text', { exact: true }).fill('   ');
  await expect(page.getByTestId('live-preview').getByRole('alert')).toHaveText('Type the text to add.');
});

test('Screenshot beautifier: gradient, padding and a dark window frame', async ({ page }) => {
  await page.goto('/tools/screenshot-beautifier');
  await fileInput(page).setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: await drawn(page, 600, 400, 'red') });
  await previewDrawn(page, 'shot.png');
  await page.getByLabel('Padding').fill('10');
  await page.getByLabel('Window frame').selectOption('dark');
  await noSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('shot_beautified.png');
  // 60 px padding on each side, an 18 px title bar.
  const out = await inspect(page, bytes, 'image/png', [[2, 2], [360, 69], [360, 300]]);
  expect([out.width, out.height]).toEqual([720, 538]);
  expect(near(out.px[0], [37, 99, 235, 255])).toBe(true); // Ocean gradient starts blue.
  expect(near(out.px[1], [31, 41, 55, 255], 10)).toBe(true); // Dark title bar.
  expect(near(out.px[2], [255, 0, 0, 255], 2)).toBe(true); // The screenshot.
});

test('Image extender: 4:3 photo to a 9:16 Story with a blurred fill', async ({ page }) => {
  await page.goto('/tools/image-extender');
  await fileInput(page).setInputFiles({ name: 'beach.jpg', mimeType: 'image/jpeg', buffer: await drawn(page, 1200, 900, 'split', 'image/jpeg') });
  await previewDrawn(page, 'beach.jpg');
  await noSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('beach_extended.jpg');
  // The photo is 1080 × 810 in the middle; the bands above and below are filled.
  const out = await inspect(page, bytes, 'image/jpeg', [[100, 100], [1000, 1800], [100, 900]]);
  expect([out.width, out.height]).toEqual([1080, 1920]);
  const [top, bottom, photo] = out.px;
  expect(near(photo, [255, 0, 0, 255], 30)).toBe(true);
  for (const band of [top, bottom]) {
    // Not empty: neither black, white nor grey, but tinted by the photo.
    expect(near(band, [0, 0, 0, 255], 25)).toBe(false);
    expect(near(band, [255, 255, 255, 255], 25)).toBe(false);
    expect(Math.max(band?.[0] ?? 0, band?.[2] ?? 0)).toBeGreaterThan(60);
  }
});

test('Image extender: mirrored edges at the top, edge colours, custom ratio', async ({ page }) => {
  await page.goto('/tools/image-extender');
  await fileInput(page).setInputFiles({ name: 'beach.png', mimeType: 'image/png', buffer: await drawn(page, 1200, 900, 'split') });
  await page.getByLabel('Size', { exact: true }).selectOption('portrait');
  await page.getByLabel('Fill the space with').selectOption('mirror');
  await page.getByLabel('Photo position').selectOption('end');
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  await previewDrawn(page, 'beach.png');
  const mirrored = await convertAndDownload(page);
  // 1080 × 1350: the photo (810 high) at the bottom; above it, its flipped copy.
  const m = await inspect(page, mirrored.bytes, 'image/png', [[100, 535], [100, 300], [1000, 300]]);
  expect([m.width, m.height]).toEqual([1080, 1350]);
  expect(near(m.px[0], [255, 255, 255, 255], 30)).toBe(true); // The white top stripe, reflected.
  expect(near(m.px[1], [255, 0, 0, 255], 30)).toBe(true);
  expect(near(m.px[2], [0, 0, 255, 255], 30)).toBe(true);

  await page.goto('/tools/image-extender');
  await fileInput(page).setInputFiles({ name: 'tall.png', mimeType: 'image/png', buffer: await drawn(page, 300, 600, 'split') });
  await page.getByLabel('Size', { exact: true }).selectOption('custom');
  await page.getByLabel('Ratio width').fill('1');
  await page.getByLabel('Ratio height').fill('1');
  await page.getByLabel('Fill the space with').selectOption('edge');
  await page.getByRole('button', { name: 'WEBP', exact: true }).click();
  const edged = await convertAndDownload(page);
  expect(edged.name).toBe('tall_extended.webp');
  // Square: the photo is 540 wide in the middle; the left side takes the red edge, the right the blue.
  const e = await inspect(page, edged.bytes, 'image/webp', [[260, 540], [820, 540]]);
  expect([e.width, e.height]).toEqual([1080, 1080]);
  expect((e.px[0]?.[0] ?? 0) > 150 && (e.px[0]?.[2] ?? 255) < 80).toBe(true);
  expect((e.px[1]?.[2] ?? 0) > 150 && (e.px[1]?.[0] ?? 255) < 80).toBe(true);
});

test('Image Converter: AVIF, GIF and BMP out; TIFF and HEIC in', async ({ page }) => {
  test.setTimeout(120_000);
  const png = await drawn(page, 160, 120, 'split');
  for (const [format, mime] of [
    ['AVIF', 'image/avif'],
    ['GIF', 'image/gif'],
    ['BMP', 'image/bmp'],
  ] as const) {
    await page.goto('/tools/image-convert');
    await fileInput(page).setInputFiles({ name: 'pic.png', mimeType: 'image/png', buffer: png });
    await page.getByRole('button', { name: format, exact: true }).click();
    const { name, bytes } = await convertAndDownload(page);
    expect(name).toBe(`pic.${format.toLowerCase()}`);
    const out = await inspect(page, bytes, mime, [[10, 60], [150, 60]]);
    expect([out.width, out.height], format).toEqual([160, 120]);
    expect(near(out.px[0], [255, 0, 0, 255], 40), format).toBe(true);
    expect(near(out.px[1], [0, 0, 255, 255], 40), format).toBe(true);
  }

  // A TIFF made with UTIF, and the HEIC fixture.
  const rgba = new Uint8Array(64 * 48 * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([0, 160, 0, 255], i);
  const tiff = Buffer.from(UTIF.encodeImage(rgba, 64, 48));
  await page.goto('/tools/image-convert');
  await fileInput(page).setInputFiles({ name: 'scan.tif', mimeType: 'image/tiff', buffer: tiff });
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  const fromTiff = await convertAndDownload(page);
  expect(fromTiff.name).toBe('scan.png');
  const t = await inspect(page, fromTiff.bytes, 'image/png', [[5, 5]]);
  expect([t.width, t.height]).toEqual([64, 48]);
  expect(near(t.px[0], [0, 160, 0, 255], 2)).toBe(true);

  await page.goto('/tools/image-convert');
  await fileInput(page).setInputFiles(path.join(import.meta.dirname, 'fixtures', 'sample.heic'));
  await page.getByRole('button', { name: 'JPG', exact: true }).click();
  const fromHeic = await convertAndDownload(page);
  expect(fromHeic.name).toBe('sample.jpg');
  const h = await inspect(page, fromHeic.bytes, 'image/jpeg');
  expect(h.width).toBeGreaterThan(0);
});

test('Image Converter refuses a TIFF whose header claims a huge picture', async ({ page }) => {
  const bomb = Buffer.from(UTIF.encodeImage(new Uint8Array(4 * 4 * 4), 4, 4, { t256: [30000], t257: [30000] } as unknown as UTIFModule.IFD));
  await page.goto('/tools/image-convert');
  await fileInput(page).setInputFiles({ name: 'bomb.tif', mimeType: 'image/tiff', buffer: bomb });
  await page.getByRole('button', { name: 'Convert remaining files' }).click();
  await expect(page.getByText(/30000 × 30000 pixels, too large to open here/)).toBeVisible({ timeout: 30_000 });

  // A small TIFF whose directory points at itself: refused quickly, the page keeps working.
  const loop = Buffer.from(UTIF.encodeImage(new Uint8Array(4 * 4 * 4), 4, 4));
  // UTIF writes big-endian ("MM") files.
  const first = loop.readUInt32BE(4);
  loop.writeUInt32BE(first, first + 2 + loop.readUInt16BE(first) * 12);
  await page.goto('/tools/image-convert');
  await fileInput(page).setInputFiles({ name: 'loop.tif', mimeType: 'image/tiff', buffer: loop });
  await page.getByRole('button', { name: 'Convert remaining files' }).click();
  await expect(page.getByText(/Could not open loop\.tif as TIFF: directories loop/)).toBeVisible({ timeout: 30_000 });
});

test('the new tools fit the screen and use the device’s words', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'mobile';
  for (const id of ['photo-filters', 'image-caption', 'screenshot-beautifier', 'image-extender', 'image-convert']) {
    await page.goto(`/tools/${id}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${id} scrolls sideways`).toBeLessThanOrEqual(0);
    if (phone) {
      await expect(page.getByText(/drag and drop|right-click/i), id).toHaveCount(0);
      await expect(page.locator('kbd'), id).toHaveCount(0);
    }
  }
});
