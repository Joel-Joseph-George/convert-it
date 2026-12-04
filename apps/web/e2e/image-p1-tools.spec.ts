import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';

/** Image tools from #66: metadata viewer, redact, watermark, favicon/ICO, signature extractor. */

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

/** An image drawn in the page. `kind`: 'noise' (photo-like), 'white', or 'signature' (paper with ink). */
async function canvasImage(page: Page, width: number, height: number, kind: string, mime = 'image/png'): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ({ width, height, kind, mime }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      if (kind === 'noise') {
        const img = ctx.createImageData(width, height);
        for (let i = 0; i < img.data.length; i += 4) {
          const x = (i / 4) % width;
          img.data[i] = (x * 5) & 255;
          img.data[i + 1] = ((i / 4 / width) * 7) & 255;
          img.data[i + 2] = (x * 13 + (i / 4 / width) * 3) & 255;
          img.data[i + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
      } else {
        ctx.fillStyle = kind === 'signature' ? '#e8e4dc' : '#ffffff';
        ctx.fillRect(0, 0, width, height);
        if (kind === 'signature') {
          ctx.strokeStyle = '#1a2340';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(100, 200);
          ctx.bezierCurveTo(150, 100, 250, 300, 300, 180);
          ctx.lineTo(400, 220);
          ctx.stroke();
        }
      }
      const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b ?? new Blob()), mime, 0.95));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      bytes.forEach((b) => (binary += String.fromCharCode(b)));
      return btoa(binary);
    },
    { width, height, kind, mime },
  );
  return Buffer.from(base64, 'base64');
}

/** Decode an image in the page: size and RGBA of the given points. */
async function inspect(page: Page, bytes: Buffer, mime: string, points: [number, number][]) {
  return page.evaluate(
    async ({ b64, mime, points }) => {
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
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
    { b64: bytes.toString('base64'), mime, points },
  );
}

/** A JPEG with an EXIF block: Make, Model and a GPS position near 52.52 N 13.40 E. */
function withExif(jpeg: Buffer): Buffer {
  const tiff = Buffer.alloc(180);
  tiff.write('MM\0*', 0, 'binary');
  tiff.writeUInt32BE(8, 4);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    tiff.writeUInt16BE(tag, at);
    tiff.writeUInt16BE(type, at + 2);
    tiff.writeUInt32BE(count, at + 4);
    if (type === 3 && count === 1) tiff.writeUInt16BE(value, at + 8);
    else tiff.writeUInt32BE(value, at + 8);
  };
  tiff.writeUInt16BE(4, 8);
  entry(10, 0x010f, 2, 8, 62);
  entry(22, 0x0110, 2, 8, 70);
  entry(34, 0x0112, 3, 1, 1);
  entry(46, 0x8825, 4, 1, 78);
  tiff.write('TestCam\0', 62, 'ascii');
  tiff.write('Model X\0', 70, 'ascii');
  tiff.writeUInt16BE(4, 78);
  entry(80, 0x0001, 2, 2, 0);
  tiff.write('N\0', 88, 'ascii');
  entry(92, 0x0002, 5, 3, 132);
  entry(104, 0x0003, 2, 2, 0);
  tiff.write('E\0', 112, 'ascii');
  entry(116, 0x0004, 5, 3, 156);
  [[52, 1], [31, 1], [0, 1], [13, 1], [24, 1], [0, 1]].forEach(([n, d], i) => {
    tiff.writeUInt32BE(n ?? 0, 132 + i * 8);
    tiff.writeUInt32BE(d ?? 1, 136 + i * 8);
  });
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const header = Buffer.from([0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 255]);
  return Buffer.concat([jpeg.subarray(0, 2), header, payload, jpeg.subarray(2)]);
}

async function noSeriousA11yIssues(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.help} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(serious, serious.join('\n')).toEqual([]);
}

test('Image metadata viewer: camera, GPS link, and a clear note when there is none', async ({ page }) => {
  await page.goto('/tools/exif-viewer');
  const photo = withExif(await canvasImage(page, 320, 200, 'noise', 'image/jpeg'));
  await page.locator('input[type=file]').setInputFiles({ name: 'holiday.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(page.getByRole('cell', { name: 'TestCam Model X' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '320 × 200 px' })).toBeVisible();
  const link = page.getByRole('link', { name: /Open in OpenStreetMap/ });
  await expect(link).toHaveAttribute('href', /openstreetmap\.org\/\?mlat=52\.5\d+&mlon=13\.4\d+/);
  await noSeriousA11yIssues(page);

  // A copy without metadata, ready to share: same picture, no camera or GPS.
  const clean = await downloaded(page, () => page.getByRole('button', { name: 'Download holiday_clean.jpg' }).click());
  expect(clean.name).toBe('holiday_clean.jpg');
  expect(clean.bytes.includes(Buffer.from('TestCam'))).toBe(false);
  expect(clean.bytes.includes(Buffer.from('Exif'))).toBe(false);
  expect((await inspect(page, clean.bytes, 'image/jpeg', [])).width).toBe(320);

  // Turned off, only the details are shown.
  const toggle = page.getByRole('checkbox', { name: /copy without metadata/ });
  await page.getByText('Also make a copy without metadata').click();
  await expect(toggle).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Download holiday_clean.jpg' })).toHaveCount(0);
  await expect(page.getByRole('cell', { name: 'TestCam Model X' })).toBeVisible();

  await page.getByRole('button', { name: 'Remove holiday.jpg' }).click();
  const plain = await canvasImage(page, 100, 80, 'white');
  await page.locator('input[type=file]').setInputFiles({ name: 'plain.png', mimeType: 'image/png', buffer: plain });
  await expect(page.getByText('plain.png has no metadata')).toBeVisible();
});

test('Redact image: keyboard-placed areas black out and pixelate, metadata is stripped', async ({ page }) => {
  await page.goto('/tools/redact-image');
  const photo = withExif(await canvasImage(page, 400, 300, 'noise', 'image/jpeg'));
  await page.locator('input[type=file]').setInputFiles({ name: 'street.jpg', mimeType: 'image/jpeg', buffer: photo });
  await page.getByRole('button', { name: 'Add area' }).click();
  // Area 1 is centred (140,105 120×90) and focused. Move it to the left edge, then grow it.
  const area = page.getByRole('group', { name: /^Area 1/ });
  await expect(area).toBeFocused();
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(area).toHaveAccessibleName(/124 by 90 pixels at 0, 105/);
  await page.getByLabel('Effect for area 1').selectOption('black');

  await page.getByRole('button', { name: 'Add area' }).click();
  await page.getByLabel('Effect for area 2').selectOption('pixelate');
  // A third area, removed with Delete.
  await page.getByRole('button', { name: 'Add area' }).click();
  await expect(page.getByRole('group', { name: /^Area 3/ })).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(page.getByRole('group', { name: /^Area 3/ })).toHaveCount(0);
  await noSeriousA11yIssues(page);

  const { name, bytes } = await downloaded(page, () => page.getByRole('button', { name: 'Download redacted image' }).click());
  expect(name).toBe('street_redacted.jpg');
  expect(bytes.includes(Buffer.from('TestCam'))).toBe(false);
  expect(bytes.includes(Buffer.from('Exif'))).toBe(false);
  // Area 2 sits at 156,117 120×90: sample two neighbouring pixels inside one 8px block.
  const out = await inspect(page, bytes, 'image/jpeg', [[60, 135], [390, 10], [158, 119], [160, 121]]);
  expect([out.width, out.height]).toEqual([400, 300]);
  const [black, outside, p1, p2] = out.px as number[][];
  expect(Math.max(...(black ?? []).slice(0, 3))).toBeLessThan(20);
  expect(Math.max(...(outside ?? []).slice(0, 3))).toBeGreaterThan(20);
  // Pixelated: neighbours inside a block match (allowing for JPEG noise).
  for (let c = 0; c < 3; c++) expect(Math.abs((p1?.[c] ?? 0) - (p2?.[c] ?? 0))).toBeLessThan(25);
});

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

test('Watermark image: tiled copies cover the whole image', async ({ page }) => {
  await page.goto('/tools/image-watermark');
  await page.getByLabel('Watermark text').fill('PROOF');
  await page.getByLabel('Colour', { exact: true }).selectOption('black');
  await page.getByLabel('Position').selectOption('tiled');
  await noSeriousA11yIssues(page);
  const white = await canvasImage(page, 600, 400, 'white');
  await page.locator('input[type=file]').setInputFiles({ name: 'blank.png', mimeType: 'image/png', buffer: white });
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('blank_watermarked.png');
  const dark = await page.evaluate(async (b64) => {
    const bin = atob(b64);
    const arr = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([arr], { type: 'image/png' }));
    const c = document.createElement('canvas');
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.drawImage(bitmap, 0, 0);
    const quads = [0, 0, 0, 0];
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < d.length; i += 4) {
      if ((d[i] ?? 255) < 200) {
        const p = i / 4;
        const q = (p % c.width < c.width / 2 ? 0 : 1) + (Math.floor(p / c.width) < c.height / 2 ? 0 : 2);
        quads[q] = (quads[q] ?? 0) + 1;
      }
    }
    return { size: [c.width, c.height], quads };
  }, bytes.toString('base64'));
  expect(dark.size).toEqual([600, 400]);
  for (const q of dark.quads) expect(q).toBeGreaterThan(50);
});

test('Watermark image: a logo in the bottom-right corner, never saved in presets', async ({ page }) => {
  await page.goto('/tools/image-watermark');
  const white = await canvasImage(page, 600, 400, 'white');
  await page.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: white });
  await page.getByLabel('Watermark type').selectOption('logo');
  // Text-only settings are hidden, including the custom colour under Colour.
  await expect(page.getByLabel('Watermark text')).toHaveCount(0);
  await expect(page.getByLabel('Colour', { exact: true })).toHaveCount(0);
  await page.getByLabel('Logo image').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await redLogo(page) });
  await expect(page.getByRole('img', { name: 'Chosen logo' })).toBeVisible();
  await noSeriousA11yIssues(page);
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('photo_watermarked.png');
  // 20% of 600 px = 120 × 60, 12 px (3%) from the edges; opacity 50% over white is pink.
  const { px } = await inspect(page, bytes, 'image/png', [[528, 358], [10, 10], [600 - 12 - 125, 358]]);
  const [inLogo, corner, beside] = px as [number[], number[], number[]];
  expect(inLogo[0]).toBeGreaterThan(240);
  expect(inLogo[1]).toBeLessThan(160);
  expect(corner).toEqual([255, 255, 255, 255]);
  expect(beside[1]).toBeGreaterThan(240);
});

test('Favicon generator: ZIP with ICO, PNG sizes, manifest and snippet', async ({ page }) => {
  await page.goto('/tools/favicon-generator');
  await noSeriousA11yIssues(page);
  const logo = await canvasImage(page, 300, 200, 'noise');
  await page.locator('input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: logo });
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('logo_favicons.zip');
  const files = unzipSync(new Uint8Array(bytes));
  expect(Object.keys(files).sort()).toEqual([
    'android-chrome-192x192.png',
    'android-chrome-512x512.png',
    'apple-touch-icon.png',
    'favicon-16x16.png',
    'favicon-32x32.png',
    'favicon-snippet.html',
    'favicon.ico',
    'site.webmanifest',
  ]);
  const pngWidth = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset).getUint32(16);
  expect(pngWidth(files['apple-touch-icon.png'] as Uint8Array)).toBe(180);
  expect(pngWidth(files['android-chrome-512x512.png'] as Uint8Array)).toBe(512);
  const ico = Buffer.from(files['favicon.ico'] as Uint8Array);
  expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 3]);
  expect([ico[6], ico[22], ico[38]]).toEqual([16, 32, 48]);
  const firstPng = ico.readUInt32LE(6 + 12);
  expect(ico.subarray(firstPng, firstPng + 4).toString('binary')).toBe('\x89PNG');
  expect(JSON.parse(Buffer.from(files['site.webmanifest'] as Uint8Array).toString()).icons).toHaveLength(2);
  expect(Buffer.from(files['favicon-snippet.html'] as Uint8Array).toString()).toContain('rel="apple-touch-icon"');
});

test('Image to ICO: the picked sizes end up in the icon', async ({ page }) => {
  await page.goto('/tools/image-to-ico');
  await page.getByLabel('256 × 256').uncheck({ force: true });
  await page.getByLabel('64 × 64').check({ force: true });
  const logo = await canvasImage(page, 128, 128, 'noise');
  await page.locator('input[type=file]').setInputFiles({ name: 'app.png', mimeType: 'image/png', buffer: logo });
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('app.ico');
  expect(bytes.readUInt16LE(4)).toBe(4);
  expect([bytes[6], bytes[22], bytes[38], bytes[54]]).toEqual([16, 32, 48, 64]);
});

test('Signature extractor: transparent, trimmed PNG of the ink', async ({ page }) => {
  await page.goto('/tools/signature-extractor');
  await page.getByLabel('Ink colour').selectOption('blue');
  await noSeriousA11yIssues(page);
  const photo = await canvasImage(page, 500, 400, 'signature', 'image/jpeg');
  await page.locator('input[type=file]').setInputFiles({ name: 'sig.jpg', mimeType: 'image/jpeg', buffer: photo });
  const { name, bytes } = await convertAndDownload(page);
  expect(name).toBe('sig_signature.png');
  const out = await inspect(page, bytes, 'image/png', [[1, 1]]);
  // Stroke spans about x 97–403 and y 150–233, plus the 8px margin.
  expect(out.width).toBeGreaterThan(300);
  expect(out.width).toBeLessThan(340);
  expect(out.height).toBeLessThan(140);
  expect(out.px[0]?.[3]).toBe(0);
  const ink = await page.evaluate(async (b64) => {
    const arr = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([arr], { type: 'image/png' }));
    const c = document.createElement('canvas');
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.drawImage(bitmap, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let opaque = 0;
    let blue = 0;
    for (let i = 0; i < d.length; i += 4) {
      if ((d[i + 3] ?? 0) > 200) {
        opaque++;
        if ((d[i + 2] ?? 0) > (d[i] ?? 0) + 80) blue++;
      }
    }
    return { opaque, blue };
  }, bytes.toString('base64'));
  expect(ink.opaque).toBeGreaterThan(500);
  expect(ink.blue / ink.opaque).toBeGreaterThan(0.9);
});
