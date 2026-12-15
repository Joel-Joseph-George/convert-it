import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { gzipSync, strToU8, unzipSync } from 'fflate';

/**
 * P3 media, data and utilities (#94). Each test drives the real page and
 * checks the downloaded file. Runs on desktop Chrome and on a Pixel 7.
 */

test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, (route) => route.abort());
});

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);

async function setFiles(page: Page, files: { name: string; mimeType: string; buffer?: Buffer }[]) {
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles(await Promise.all(files.map(async (f) => ({ ...f, buffer: f.buffer ?? (await readFile(fixture(f.name))) }))));
}

async function download(page: Page, button = page.getByRole('button', { name: 'Download', exact: true })) {
  await expect(button).toBeVisible({ timeout: 150_000 });
  const pending = page.waitForEvent('download');
  await button.click();
  const d = await pending;
  const path = await d.path();
  if (!path) throw new Error('Download missing');
  return { name: d.suggestedFilename(), bytes: await readFile(path) };
}

async function expectNoSeriousA11yIssues(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 5).map((n) => n.target.join(' ')).join('\n  ')}`);
  expect(serious, serious.join('\n')).toEqual([]);
}

/** Duration, picture size and number of text tracks, read by a <video> element. */
async function probe(page: Page, bytes: Buffer, mime: string) {
  return page.evaluate(
    async ({ b64, mime }) => {
      const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const el = document.createElement('video');
      el.preload = 'auto';
      el.src = URL.createObjectURL(new Blob([data], { type: mime }));
      await new Promise<void>((resolve, reject) => {
        el.onloadedmetadata = () => resolve();
        el.onerror = () => reject(new Error('could not load output'));
      });
      if (!Number.isFinite(el.duration)) {
        el.currentTime = 1e9;
        await new Promise((r) => (el.ondurationchange = r));
      }
      return { duration: el.duration, width: el.videoWidth, height: el.videoHeight };
    },
    { b64: bytes.toString('base64'), mime },
  );
}

const ebml = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
const ascii = (b: Buffer, start: number, end: number) => b.subarray(start, end).toString('latin1');

test.describe('media', () => {
  test.describe.configure({ timeout: 240_000 });

  test('Video Converter: WebM and a GIF to MKV in one go, WebM to MOV', async ({ page }) => {
    await page.goto('/tools/video-convert');
    await setFiles(page, [
      { name: 'clip.webm', mimeType: 'video/webm' },
      { name: 'anim.gif', mimeType: 'image/gif' },
    ]);
    await page.getByRole('button', { name: 'MKV', exact: true }).click();
    await page.getByRole('button', { name: /^Convert/ }).click();
    const buttons = page.getByRole('button', { name: 'Download', exact: true });
    await expect(buttons).toHaveCount(2, { timeout: 200_000 });
    const outs = [await download(page, buttons.nth(0)), await download(page, buttons.nth(1))];
    expect(outs.map((o) => o.name).sort()).toEqual(['anim.mkv', 'clip.mkv']);
    for (const o of outs) {
      expect(o.bytes.subarray(0, 4)).toEqual(ebml);
      expect(o.bytes.includes(Buffer.from('matroska'))).toBe(true);
    }
    const gif = outs.find((o) => o.name === 'anim.mkv');
    // The 95×63 GIF is rounded down to an even size for H.264.
    expect(await probe(page, gif?.bytes ?? Buffer.alloc(0), 'video/x-matroska')).toMatchObject({ width: 94, height: 62 });

    await page.goto('/tools/video-convert');
    await setFiles(page, [{ name: 'clip.webm', mimeType: 'video/webm' }]);
    await page.getByRole('button', { name: 'MOV', exact: true }).click();
    await page.getByRole('button', { name: /^Convert/ }).click();
    const mov = await download(page);
    expect(mov.name).toBe('clip.mov');
    expect(ascii(mov.bytes, 4, 10)).toBe('ftypqt');
  });

  test('Audio Converter: WAV to Opus and to audio-only WebM', async ({ page }) => {
    for (const [label, ext] of [
      ['OPUS', 'opus'],
      ['WEBM', 'webm'],
    ] as const) {
      await page.goto('/tools/audio-convert');
      await setFiles(page, [{ name: 'tone.wav', mimeType: 'audio/wav' }]);
      await page.getByRole('button', { name: label, exact: true }).click();
      await page.getByRole('button', { name: /^Convert/ }).click();
      const { name, bytes } = await download(page);
      expect(name).toBe(`tone.${ext}`);
      if (ext === 'opus') {
        expect(ascii(bytes, 0, 4)).toBe('OggS');
        expect(bytes.includes(Buffer.from('OpusHead'))).toBe(true);
      } else {
        expect(bytes.subarray(0, 4)).toEqual(ebml);
        expect(bytes.includes(Buffer.from('A_OPUS'))).toBe(true);
        expect(bytes.includes(Buffer.from('V_VP'))).toBe(false);
      }
    }
  });

  test('Merge Videos: same-format clips are copied; mixed clips are re-encoded with silence added', async ({ page }) => {
    const ffmpeg: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('ffmpeg-core')) ffmpeg.push(r.url());
    });
    await page.goto('/tools/merge-videos');
    await setFiles(page, [
      { name: 'clip.webm', mimeType: 'video/webm' },
      { name: 'clip.webm', mimeType: 'video/webm' },
    ]);
    await expect(page.getByTestId('merge-list').getByRole('listitem')).toHaveCount(2);
    await page.getByRole('button', { name: 'WebM', exact: true }).click();
    await expectNoSeriousA11yIssues(page);
    await page.getByRole('button', { name: 'Merge videos', exact: true }).click();
    const copied = await download(page);
    expect(copied.name).toBe('clip-merged.webm');
    const one = await probe(page, await readFile(fixture('clip.webm')), 'video/webm');
    const joined = await probe(page, copied.bytes, 'video/webm');
    expect(joined.duration).toBeGreaterThan(one.duration * 2 - 0.3);
    expect(joined.duration).toBeLessThan(one.duration * 2 + 0.3);
    expect(joined.width).toBe(640);
    expect(ffmpeg).toEqual([]);

    await page.getByRole('button', { name: 'Remove clip.webm' }).first().click();
    await page.getByLabel('Add more videos').setInputFiles({ name: 'quiet.mp4', mimeType: 'video/mp4', buffer: await readFile(fixture('quiet.mp4')) });
    await page.getByRole('button', { name: 'Move quiet.mp4 up' }).click();
    await page.getByRole('button', { name: 'MP4', exact: true }).click();
    await page.getByRole('button', { name: 'Merge videos', exact: true }).click();
    const mixed = await download(page);
    expect(mixed.name).toBe('quiet-merged.mp4');
    expect(ascii(mixed.bytes, 4, 8)).toBe('ftyp');
    const out = await probe(page, mixed.bytes, 'video/mp4');
    // 1 s + the WebM, at the first clip's 320×240.
    expect(out.duration).toBeGreaterThan(one.duration + 0.7);
    expect(out).toMatchObject({ width: 320, height: 240 });
    expect(ffmpeg.length).toBeGreaterThan(0);
  });

  test('Add Subtitles: an SRT goes into an MP4 and an MKV as a subtitle track', async ({ page }) => {
    const srt = Buffer.from('1\n00:00:00,100 --> 00:00:00,900\nHello subtitles\n');
    for (const [label, ext] of [
      ['MP4', 'mp4'],
      ['MKV', 'mkv'],
    ] as const) {
      await page.goto('/tools/add-subtitles');
      await setFiles(page, [
        { name: 'quiet.mp4', mimeType: 'video/mp4' },
        { name: 'words.srt', mimeType: 'application/x-subrip', buffer: srt },
      ]);
      await page.getByRole('button', { name: label, exact: true }).click();
      await page.getByLabel('Subtitle language').selectOption('mal');
      await page.getByRole('button', { name: /^Convert/ }).click();
      const { name, bytes } = await download(page);
      expect(name).toBe(`quiet-subtitled.${ext}`);
      expect(bytes.includes(Buffer.from('Hello subtitles'))).toBe(true);
      if (ext === 'mp4') {
        expect(bytes.includes(Buffer.from('tx3g'))).toBe(true);
      } else {
        expect(bytes.includes(Buffer.from('S_TEXT/UTF8'))).toBe(true);
        expect(bytes.includes(Buffer.from('mal'))).toBe(true);
      }
    }
  });
});

test.describe('text and data', () => {
  test('SRT ⇄ VTT: converts and shifts', async ({ page }) => {
    await page.goto('/tools/subtitle-converter');
    await page.getByLabel('Text', { exact: true }).fill('1\n00:00:01,000 --> 00:00:02,000\nHi\n');
    await page.getByLabel('Shift timing (seconds, negative is earlier)').fill('2');
    const region = page.getByRole('region', { name: 'WebVTT' });
    await expect(region.locator('pre')).toHaveText(/WEBVTT\s+00:00:03\.000 --> 00:00:04\.000\s+Hi/);
    const { name, bytes } = await download(page, page.getByRole('button', { name: 'Download WebVTT' }));
    expect(name).toBe('subtitles.vtt');
    expect(bytes.toString()).toContain('00:00:03.000 --> 00:00:04.000');
    await expectNoSeriousA11yIssues(page);
  });

  test('Text Redactor: hides emails, phones and cards', async ({ page }) => {
    await page.goto('/tools/text-redactor');
    await page.getByLabel('Text', { exact: true }).fill('Write to ada@example.com, call +44 20 7946 0958, card 4111 1111 1111 1111.');
    await page.getByLabel('Replace with').selectOption('label');
    const out = page.getByRole('region', { name: 'Redacted text' }).locator('pre');
    await expect(out).toHaveText('Write to [EMAIL], call [PHONE], card [CARD].');
    await expect(page.getByText('Hidden: 1 email, 1 phone number, 1 card number.')).toBeVisible();
    const { bytes } = await download(page, page.getByRole('button', { name: 'Download Redacted text' }));
    expect(bytes.toString()).not.toContain('ada@');
    await expectNoSeriousA11yIssues(page);
  });

  test('Extract: emails without duplicates, numbers with a sum', async ({ page }) => {
    await page.goto('/tools/text-extract');
    const box = page.getByLabel('Text', { exact: true });
    await box.fill('ada@example.com, bob@test.org and ADA@example.com');
    await expect(page.getByRole('region', { name: 'Emails' }).locator('pre')).toHaveText('ada@example.com\nbob@test.org');
    await page.getByLabel('Find').selectOption('number');
    await box.fill('Costs: 10, 20.5 and 1,000');
    await expect(page.getByText('Sum', { exact: true }).locator('..')).toContainText('1,030.5');
    await expectNoSeriousA11yIssues(page);
  });

  test('Excel to CSV opens an ODS file', async ({ page }) => {
    await page.goto('/tools/excel-to-csv');
    await setFiles(page, [{ name: 'sheet.ods', mimeType: 'application/vnd.oasis.opendocument.spreadsheet', buffer: await readFile(fixture('sheet.ods')) }]);
    await page.getByRole('button', { name: /^Convert/ }).click();
    const { name, bytes } = await download(page);
    expect(name).toBe('sheet.csv');
    expect(bytes.toString().trim()).toBe('name,qty\napples,3\npears,5');
  });
});

test.describe('files and utilities', () => {
  test('Batch Rename: pattern and numbering, as a ZIP', async ({ page }) => {
    await page.goto('/tools/batch-rename');
    await setFiles(page, [
      { name: 'IMG_1.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('one') },
      { name: 'IMG_2.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('two') },
    ]);
    await page.getByRole('textbox', { name: /^New name/ }).fill('holiday-{n}');
    await expect(page.getByRole('region', { name: 'New names' }).getByRole('cell', { name: 'holiday-2.jpg' })).toBeVisible();
    const { name, bytes } = await download(page, page.getByRole('button', { name: 'Download renamed-files.zip' }));
    expect(name).toBe('renamed-files.zip');
    const zip = unzipSync(new Uint8Array(bytes));
    expect(Object.keys(zip)).toEqual(['holiday-1.jpg', 'holiday-2.jpg']);
    expect(Buffer.from(zip['holiday-2.jpg'] ?? []).toString()).toBe('two');
    await expectNoSeriousA11yIssues(page);
  });

  test('Barcode: EAN-13 as PNG and SVG, and a clear error for bad input', async ({ page }) => {
    await page.goto('/tools/barcode-generator');
    await page.getByLabel('Type').selectOption('EAN13');
    await page.getByLabel('Text', { exact: true }).fill('590123412345');
    await expect(page.getByRole('img', { name: 'EAN-13 for 590123412345' })).toBeVisible();
    const png = await download(page, page.getByRole('button', { name: 'Download Barcode', exact: true }));
    expect(png.name).toBe('barcode-590123412345.png');
    expect(png.bytes.subarray(1, 4).toString()).toBe('PNG');
    const svg = await download(page, page.getByRole('button', { name: 'Download barcode-590123412345.svg' }));
    // The check digit is added: 590123412345 → 5 901234 123457.
    expect(svg.bytes.toString()).toMatch(/^<svg[\s\S]*>901234<[\s\S]*>123457</);
    await page.getByLabel('Text', { exact: true }).fill('ABC');
    await expect(page.getByText(/can't be a EAN-13/)).toBeVisible();
    await expectNoSeriousA11yIssues(page);
  });

  test('Colour converter: formats and contrast check', async ({ page }) => {
    await page.goto('/tools/color-converter');
    await page.getByRole('textbox', { name: 'Colour', exact: true }).fill('tomato');
    await expect(page.getByRole('button', { name: 'Copy HEX #ff6347' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy RGB rgb(255 99 71)' })).toBeVisible();
    await page.getByLabel('Check contrast against', { exact: true }).fill('#000');
    await expect(page.getByText('Contrast ratio', { exact: true }).locator('..')).toContainText(/\d+\.\d\d:1/);
    // The system picker sets the colour too.
    await page.getByLabel('Pick colour', { exact: true }).fill('#ffffff');
    await expect(page.getByRole('textbox', { name: 'Colour', exact: true })).toHaveValue('#ffffff');
    await expect(page.getByText('Contrast ratio', { exact: true }).locator('..')).toContainText('21.00:1');
    await page.getByLabel('Check contrast against', { exact: true }).fill('white');
    await expect(page.getByText('Contrast ratio', { exact: true }).locator('..')).toContainText('1.00:1');
    await expect(page.getByText('AA normal text', { exact: true }).locator('..')).toContainText('Fail');
    await expectNoSeriousA11yIssues(page);
  });

  test('Extract: a .tar.gz and a .gz', async ({ page }) => {
    // A one-file ustar archive built here: header, data, end blocks.
    const header = Buffer.alloc(512);
    header.write('logs/app.txt', 0);
    header.write('0000644\0', 100);
    header.write('00000000005\0', 124);
    header.write('14000000000\0', 136);
    header.write('0', 156);
    header.write('ustar\x0000', 257);
    header.write('        ', 148);
    let sum = 0;
    for (const b of header) sum += b;
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    const tar = Buffer.concat([header, Buffer.from('hello'), Buffer.alloc(507), Buffer.alloc(1024)]);

    await page.goto('/tools/extract-zip');
    await setFiles(page, [{ name: 'logs.tar.gz', mimeType: 'application/gzip', buffer: Buffer.from(gzipSync(tar)) }]);
    await expect(page.getByRole('region', { name: 'Contents' }).getByRole('cell', { name: 'logs/app.txt' })).toBeVisible();
    const file = await download(page, page.getByRole('button', { name: 'Download app.txt' }));
    expect(file.bytes.toString()).toBe('hello');

    await page.goto('/tools/extract-zip');
    await setFiles(page, [{ name: 'notes.txt.gz', mimeType: 'application/gzip', buffer: Buffer.from(gzipSync(strToU8('gz text'))) }]);
    const gz = await download(page, page.getByRole('button', { name: 'Download notes.txt' }));
    expect(gz.bytes.toString()).toBe('gz text');
    await expectNoSeriousA11yIssues(page);
  });
});
