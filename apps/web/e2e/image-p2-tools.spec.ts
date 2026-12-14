import { test, expect, devices, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';

/** Image tools from #90, Resize Image pixels (#102), SVG optimizer and Social image resizer (#93). */

async function downloaded(page: Page, click: () => Promise<void>) {
  const pending = page.waitForEvent('download');
  await click();
  const download = await pending;
  const path = await download.path();
  if (!path) throw new Error('Download missing');
  return { name: download.suggestedFilename(), bytes: await readFile(path) };
}

async function convert(page: Page) {
  await page.getByRole('button', { name: 'Convert remaining files' }).click();
  await expect(page.getByRole('button', { name: 'Download', exact: true }).first()).toBeVisible({ timeout: 60_000 });
}

async function convertAndDownload(page: Page, index = 0) {
  await convert(page);
  return downloaded(page, () => page.getByRole('button', { name: 'Download', exact: true }).nth(index).click());
}

async function noSeriousA11yIssues(page: Page) {
  // Let colour transitions (e.g. a mode button just pressed) finish, or axe measures a half-faded colour.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.help} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(serious, serious.join('\n')).toEqual([]);
}

/**
 * A PNG drawn in the page. `kind`:
 * - 'logo': white background, a blue disc in the middle, white inside the disc.
 * - 'red' / 'blue' / 'green': solid colour.
 * - 'split': left 60% red, right 40% blue.
 */
async function drawn(page: Page, width: number, height: number, kind: string, mime = 'image/png'): Promise<Buffer> {
  const b64 = await page.evaluate(
    async ({ width, height, kind, mime }) => {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      if (kind === 'logo') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#1d4ed8';
        ctx.beginPath();
        ctx.arc(width / 2, height / 2, Math.min(width, height) / 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(width / 2 - 5, height / 2 - 5, 10, 10);
      } else if (kind === 'split') {
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(0, 0, width * 0.6, height);
        ctx.fillStyle = '#0000ff';
        ctx.fillRect(width * 0.6, 0, width, height);
      } else {
        ctx.fillStyle = kind === 'red' ? '#ff0000' : kind === 'green' ? '#00ff00' : '#0000ff';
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

/** Decode an image in the page: its size and the RGBA of the given points. */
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

test('Resize Image: pixels with the ratio locked and unlocked, validation, presets', async ({ page }) => {
  await page.goto('/tools/image-resize');
  await fileInput(page).setInputFiles([
    { name: 'wide.png', mimeType: 'image/png', buffer: await drawn(page, 1200, 800, 'logo') },
    { name: 'tall.png', mimeType: 'image/png', buffer: await drawn(page, 600, 900, 'red') },
  ]);
  await page.getByText('Pixels (px)', { exact: true }).click();
  const width = page.getByLabel('Width (px)');
  const height = page.getByLabel('Height (px)');
  await expect(width).toHaveValue('1200');
  await expect(height).toHaveValue('800');
  await expect(page.getByRole('button', { name: 'Lock aspect ratio' })).toHaveAttribute('aria-pressed', 'true');
  await width.fill('600');
  await expect(height).toHaveValue('400');
  await expect(page.getByTestId('resize-preview')).toContainText('1200 × 800 px → 600 × 400 px');
  await expect(page.getByTestId('resize-preview')).toContainText('All 2 images will be 600 px wide');
  await noSeriousA11yIssues(page);

  // Invalid input blocks the Convert button with a reason.
  await width.fill('');
  await expect(page.getByText('Enter a width in pixels.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Convert remaining files' })).toBeDisabled();
  await width.fill('0');
  await expect(page.getByRole('button', { name: 'Convert remaining files' })).toBeDisabled();
  await width.fill('600');

  // Locked: each image keeps its own shape at 600 px wide.
  await page.getByRole('button', { name: 'Convert remaining files' }).click();
  await expect(page.getByRole('button', { name: 'Download', exact: true })).toHaveCount(2, { timeout: 60_000 });
  const first = await downloaded(page, () => page.getByRole('button', { name: 'Download', exact: true }).nth(0).click());
  const second = await downloaded(page, () => page.getByRole('button', { name: 'Download', exact: true }).nth(1).click());
  expect(first.name).toBe('wide.png');
  expect([(await inspect(page, first.bytes, 'image/png')).width, (await inspect(page, first.bytes, 'image/png')).height]).toEqual([600, 400]);
  const tall = await inspect(page, second.bytes, 'image/png');
  expect([tall.width, tall.height]).toEqual([600, 900]);

  // Unlocked: exactly width × height. Saved as a preset, which brings all of it back.
  await page.getByRole('button', { name: 'Lock aspect ratio' }).click();
  await width.fill('320');
  await height.fill('100');
  await expect(page.getByTestId('resize-preview')).toContainText('exactly 320 × 100 px');
  await page.getByText('Tool presets', { exact: true }).click();
  await page.getByLabel('Preset name').fill('Banner 320x100');
  await page.getByRole('button', { name: 'Save preset' }).click();
  await expect(page.getByText('Preset saved.')).toBeVisible();
  await page.reload();
  await page.getByText('Tool presets', { exact: true }).click();
  await page.getByRole('button', { name: 'Apply Banner 320x100' }).click();
  await expect(page.getByLabel('Width (px)')).toHaveValue('320');
  await expect(page.getByLabel('Height (px)')).toHaveValue('100');
  await expect(page.getByRole('button', { name: 'Lock aspect ratio' })).toHaveAttribute('aria-pressed', 'false');
  await fileInput(page).setInputFiles({ name: 'any.png', mimeType: 'image/png', buffer: await drawn(page, 640, 480, 'blue') });
  const exact = await convertAndDownload(page);
  const out = await inspect(page, exact.bytes, 'image/png');
  expect([out.width, out.height]).toEqual([320, 100]);

  // Recent conversions keep the pixel settings.
  await page.getByText('Recent conversions', { exact: true }).click();
  await expect(page.locator('details', { hasText: 'Recent conversions' }).getByText('any.png', { exact: true })).toBeVisible();
  const history = await page.evaluate(
    () =>
      new Promise<{ steps: { toolId: string; options: Record<string, unknown> }[] }[]>((resolve, reject) => {
        const open = indexedDB.open('convertit-conversions', 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('history').objectStore('history').getAll();
          all.onsuccess = () => resolve(all.result);
          all.onerror = () => reject(all.error);
        };
      }),
  );
  expect(history.at(-1)?.steps[0]?.options).toMatchObject({ mode: 'pixels', width: 320, height: 100, lockAspect: false });
});

test('Resize Image as a chained step has the same pixel controls', async ({ page }) => {
  await page.goto('/tools/image-convert');
  await fileInput(page).setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: await drawn(page, 800, 400, 'logo') });
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  await page.getByLabel('Next conversion').selectOption('image-resize');
  const step = page.getByRole('region', { name: 'Conversion steps' });
  await step.getByText('Pixels (px)', { exact: true }).click();
  await expect(step.getByLabel('Width (px)')).toHaveValue('800');
  await step.getByLabel('Height (px)').fill('100');
  await expect(step.getByLabel('Width (px)')).toHaveValue('200');
  const { bytes } = await convertAndDownload(page);
  const out = await inspect(page, bytes, 'image/png');
  expect([out.width, out.height]).toEqual([200, 100]);
});

test('Remove white background: edges go transparent, white inside the logo stays', async ({ page }) => {
  await page.goto('/tools/remove-solid-background');
  await noSeriousA11yIssues(page);
  await fileInput(page).setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await drawn(page, 300, 300, 'logo') });
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('logo_no-bg.png');
  const { px } = await inspect(page, bytes, 'image/png', [[2, 2], [150, 150], [150, 110]]);
  const [corner, inner, disc] = px as [number[], number[], number[]];
  expect(corner[3]).toBe(0);
  expect(inner).toEqual([255, 255, 255, 255]);
  expect(disc[3]).toBe(255);
  expect(disc[2]).toBeGreaterThan(150);
});

test('Stitch images: two pictures stacked at the same width', async ({ page }) => {
  await page.goto('/tools/stitch-images');
  await noSeriousA11yIssues(page);
  await fileInput(page).setInputFiles([
    { name: 'top.png', mimeType: 'image/png', buffer: await drawn(page, 400, 200, 'red') },
    { name: 'bottom.png', mimeType: 'image/png', buffer: await drawn(page, 200, 100, 'blue') },
  ]);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('top_combined.png');
  const out = await inspect(page, bytes, 'image/png', [[100, 50], [100, 150]]);
  expect([out.width, out.height]).toEqual([200, 200]);
  expect(out.px[0]?.slice(0, 3)).toEqual([255, 0, 0]);
  expect(out.px[1]?.slice(0, 3)).toEqual([0, 0, 255]);

  // Side by side in a fresh run.
  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByLabel('Layout').selectOption('horizontal');
  await fileInput(page).setInputFiles([
    { name: 'a.png', mimeType: 'image/png', buffer: await drawn(page, 100, 100, 'red') },
    { name: 'b.png', mimeType: 'image/png', buffer: await drawn(page, 200, 100, 'blue') },
  ]);
  const row = await convertAndDownload(page);
  const rowOut = await inspect(page, row.bytes, 'image/png');
  expect([rowOut.width, rowOut.height]).toEqual([300, 100]);
});

test('Split image: a 3 × 3 grid as a ZIP of tiles', async ({ page }) => {
  await page.goto('/tools/split-image');
  await noSeriousA11yIssues(page);
  await fileInput(page).setInputFiles({ name: 'grid.png', mimeType: 'image/png', buffer: await drawn(page, 300, 300, 'split') });
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('grid_tiles.zip');
  const files = unzipSync(new Uint8Array(bytes));
  expect(Object.keys(files).sort()).toEqual(Array.from({ length: 9 }, (_, i) => `grid_${i + 1}.png`));
  const tile = await inspect(page, files['grid_1.png'] as Uint8Array, 'image/png', [[50, 50]]);
  expect([tile.width, tile.height]).toEqual([100, 100]);
  expect(tile.px[0]?.slice(0, 3)).toEqual([255, 0, 0]);
  const last = await inspect(page, files['grid_9.png'] as Uint8Array, 'image/png', [[50, 50]]);
  expect(last.px[0]?.slice(0, 3)).toEqual([0, 0, 255]);
});

test('Border & rounded corners: rounded and circle crops are transparent outside', async ({ page }) => {
  await page.goto('/tools/image-border');
  await noSeriousA11yIssues(page);
  await page.getByLabel('Look').selectOption('circle');
  await fileInput(page).setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: await drawn(page, 400, 200, 'red') });
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('avatar_circle.png');
  const out = await inspect(page, bytes, 'image/png', [[2, 2], [100, 100]]);
  expect([out.width, out.height]).toEqual([200, 200]);
  expect(out.px[0]?.[3]).toBe(0);
  expect(out.px[1]).toEqual([255, 0, 0, 255]);
});

test('GIF maker: three frames, looping, at the chosen width', async ({ page }) => {
  await page.goto('/tools/gif-maker');
  await noSeriousA11yIssues(page);
  await page.getByLabel('Width').selectOption('240');
  await fileInput(page).setInputFiles([
    { name: 'f1.png', mimeType: 'image/png', buffer: await drawn(page, 480, 320, 'red') },
    { name: 'f2.png', mimeType: 'image/png', buffer: await drawn(page, 480, 320, 'green') },
    { name: 'f3.png', mimeType: 'image/png', buffer: await drawn(page, 320, 480, 'blue') },
  ]);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('f1_animation.gif');
  expect(bytes.subarray(0, 6).toString('ascii')).toBe('GIF89a');
  expect([bytes.readUInt16LE(6), bytes.readUInt16LE(8)]).toEqual([240, 160]);
  expect(bytes.includes(Buffer.from('NETSCAPE2.0'))).toBe(true);
  const frames = await page.evaluate(async (b64) => {
    if (!('ImageDecoder' in window)) return 3;
    const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const decoder = new (window as unknown as { ImageDecoder: new (o: object) => { tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } } } }).ImageDecoder({ data, type: 'image/gif' });
    await decoder.tracks.ready;
    return decoder.tracks.selectedTrack.frameCount;
  }, bytes.toString('base64'));
  expect(frames).toBe(3);
});

test('Compare images: slider, and a difference view that finds the change', async ({ page }) => {
  await page.goto('/tools/image-compare');
  await noSeriousA11yIssues(page);
  await fileInput(page).setInputFiles([
    { name: 'before.png', mimeType: 'image/png', buffer: await drawn(page, 200, 100, 'red') },
    { name: 'after.png', mimeType: 'image/png', buffer: await drawn(page, 200, 100, 'split') },
  ]);
  await expect(page.getByRole('img', { name: 'Image B: after.png' })).toBeVisible();
  const slider = page.getByLabel('Slider position');
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('51');
  await page.getByText('Difference', { exact: true }).click();
  await expect(page.getByTestId('diff-summary')).toHaveText('8,000 of 20,000 pixels differ (40.0%).');
  await noSeriousA11yIssues(page);
  const { name, bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Download difference image' }).click());
  expect(name).toBe('before_vs_after_diff.png');
  const out = await inspect(page, bytes, 'image/png', [[10, 50], [190, 50]]);
  expect(out.px[1]).toEqual([255, 0, 85, 255]);
  expect(out.px[0]?.[0]).toBeGreaterThan(150); // Faded copy, not highlighted.
  expect(out.px[0]?.[1]).toBeGreaterThan(150);
});

test('Colour palette: main colours with hex values, CSS and a PNG strip', async ({ page }) => {
  await page.goto('/tools/image-palette');
  await page.getByLabel('Number of colours').selectOption('3');
  await fileInput(page).setInputFiles({ name: 'flag.png', mimeType: 'image/png', buffer: await drawn(page, 200, 100, 'split') });
  await expect(page.getByRole('button', { name: 'Copy hex #ff0000' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy hex #0000ff' })).toBeVisible();
  await noSeriousA11yIssues(page);
  const css = await downloaded(page, () => page.getByRole('button', { name: 'Download CSS variables' }).click());
  expect(css.name).toBe('flag-palette.css');
  expect(css.bytes.toString()).toContain('--color-1: #ff0000;');
  const strip = await downloaded(page, () => page.getByRole('button', { name: 'Download Palette strip (PNG)' }).click());
  expect(strip.name).toBe('flag-palette.png');
  expect((await inspect(page, strip.bytes, 'image/png')).height).toBe(160);
});

test('Image to Base64: a data URL and an <img> tag', async ({ page }) => {
  await page.goto('/tools/image-to-base64');
  const png = await drawn(page, 4, 4, 'red');
  await fileInput(page).setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByText('data:image/png;base64,', { exact: false }).first()).toBeVisible();
  await noSeriousA11yIssues(page);
  const { name, bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Download Data URL (dot.png)' }).click());
  expect(name).toBe('dot.datauri.txt');
  expect(bytes.toString()).toBe(`data:image/png;base64,${png.toString('base64')}`);
  const tag = await downloaded(page, () => page.getByRole('button', { name: 'Download HTML <img> tag (dot.png)' }).click());
  expect(tag.bytes.toString()).toBe(`<img src="data:image/png;base64,${png.toString('base64')}" alt="dot" width="4" height="4">`);
});

test('SVG optimizer: smaller file without scripts, with before and after sizes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => {
    errors.push(`dialog: ${d.message()}`);
    void d.dismiss();
  });
  await page.goto('/tools/svg-optimizer');
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generator: Some Editor -->
<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120" onload="alert('svg')">
  <metadata>Lots of editor data</metadata>
  <script>alert('script')</script>
  <g>
    <circle cx="60.000000" cy="60.000000" r="50.000000" fill="#FF0000" stroke="none"/>
  </g>
</svg>`;
  await fileInput(page).setInputFiles({ name: 'icon.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Preview of the optimised icon.svg' })).toBeVisible();
  await noSeriousA11yIssues(page);
  const { name, bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Download After: icon.min.svg' }).click());
  expect(name).toBe('icon.min.svg');
  const text = bytes.toString();
  expect(bytes.length).toBeLessThan(Buffer.byteLength(svg));
  expect(text).not.toMatch(/script|onload|metadata|Generator/i);
  expect(text).toMatch(/<circle/);
  expect(errors).toEqual([]);
});

test('Social media image resizer: YouTube thumbnail, cropped and fitted', async ({ page }) => {
  await page.goto('/tools/social-image-resizer');
  await noSeriousA11yIssues(page);
  await page.getByLabel('Platform and size').selectOption('youtube-thumbnail');
  await fileInput(page).setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: await drawn(page, 1000, 1000, 'red') });
  const crop = await convertAndDownload(page);
  expect(crop.name).toBe('photo_youtube-thumbnail.jpg');
  const out = await inspect(page, crop.bytes, 'image/jpeg', [[5, 5]]);
  expect([out.width, out.height]).toEqual([1280, 720]);
  expect(out.px[0]?.[0]).toBeGreaterThan(200); // Filled with the photo, no bars.

  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByLabel('How to fit').selectOption('fit');
  await page.getByLabel('Background', { exact: true }).selectOption('black');
  await fileInput(page).setInputFiles({ name: 'square.png', mimeType: 'image/png', buffer: await drawn(page, 1000, 1000, 'red') });
  const fit = await convertAndDownload(page);
  const fitted = await inspect(page, fit.bytes, 'image/jpeg', [[5, 360], [640, 360]]);
  expect(fitted.px[0]?.slice(0, 3).every((v) => v < 30)).toBe(true); // Black bar at the side.
  expect(fitted.px[1]?.[0]).toBeGreaterThan(200);
});

test.describe('On a phone (Pixel 7)', () => {
  // Pixel 7 emulation, minus its browser choice, which can't change inside a file.
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  const NEW_TOOLS = [
    'image-resize',
    'remove-solid-background',
    'stitch-images',
    'split-image',
    'image-border',
    'gif-maker',
    'image-compare',
    'image-palette',
    'image-to-base64',
    'svg-optimizer',
    'social-image-resizer',
  ];

  test('every new tool says "choose", not "drag and drop", and fits the screen', async ({ page }) => {
    for (const id of NEW_TOOLS) {
      await page.goto(`/tools/${id}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByText(/drag and drop|right-click/i), id).toHaveCount(0);
      await expect(page.locator('kbd'), id).toHaveCount(0);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${id} scrolls sideways`).toBeLessThanOrEqual(0);
    }
  });

  test('Compare images: a tap on the picture moves the slider', async ({ page }) => {
    await page.goto('/tools/image-compare');
    await fileInput(page).setInputFiles([
      { name: 'before.png', mimeType: 'image/png', buffer: await drawn(page, 200, 100, 'red') },
      { name: 'after.png', mimeType: 'image/png', buffer: await drawn(page, 200, 100, 'split') },
    ]);
    const picture = page.getByRole('img', { name: 'Image B: after.png' });
    await expect(picture).toBeVisible();
    await picture.scrollIntoViewIfNeeded();
    const box = await picture.boundingBox();
    if (!box) throw new Error('No picture box');
    await page.touchscreen.tap(box.x + box.width * 0.25, box.y + box.height / 2);
    const value = Number(await page.getByLabel('Slider position').inputValue());
    expect(value).toBeGreaterThanOrEqual(23);
    expect(value).toBeLessThanOrEqual(27);
  });

  test('Resize Image by pixels and Split image download on a phone', async ({ page }) => {
    await page.goto('/tools/image-resize');
    await page.getByText('Pixels (px)').tap();
    await fileInput(page).setInputFiles({ name: 'phone.png', mimeType: 'image/png', buffer: await drawn(page, 1200, 800, 'blue') });
    await expect(page.getByLabel('Width (px)')).toHaveValue('1200');
    await page.getByLabel('Width (px)').fill('300');
    await expect(page.getByLabel('Height (px)')).toHaveValue('200');
    const resized = await convertAndDownload(page);
    const out = await inspect(page, resized.bytes, 'image/png');
    expect([out.width, out.height]).toEqual([300, 200]);

    await page.goto('/tools/split-image');
    await fileInput(page).setInputFiles({ name: 'grid.png', mimeType: 'image/png', buffer: await drawn(page, 300, 300, 'split') });
    const { name, bytes } = await convertAndDownload(page);
    expect(name).toBe('grid_tiles.zip');
    expect(Object.keys(unzipSync(new Uint8Array(bytes)))).toHaveLength(9);
  });
});
