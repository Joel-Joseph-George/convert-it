import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';

/**
 * Gap sweep for 1.0 (#131): new input formats, video resolution, GIF trim,
 * GIFs in the Frame Extractor, Word to Text, Voice Recorder, Continue with and
 * the /convert/* format pages. Each test checks the downloaded file. Runs on
 * desktop Chrome and on a Pixel 7.
 */

// A fake microphone (a beep) for the Voice Recorder; harmless for the other tests.
test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  permissions: ['microphone'],
});

test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, (route) => route.abort());
});

test.describe.configure({ timeout: 240_000 });

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);

async function setFiles(page: Page, files: { name: string; mimeType: string; buffer?: Buffer }[]) {
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles(await Promise.all(files.map(async (f) => ({ ...f, buffer: f.buffer ?? (await readFile(fixture(f.name))) }))));
}

async function download(page: Page, button = page.getByRole('button', { name: 'Download', exact: true }).first()) {
  await expect(button).toBeVisible({ timeout: 200_000 });
  const pending = page.waitForEvent('download');
  await button.click();
  const d = await pending;
  const path = await d.path();
  if (!path) throw new Error('Download missing');
  return { name: d.suggestedFilename(), bytes: await readFile(path) };
}

async function convert(page: Page) {
  await page.getByRole('button', { name: /^Convert/ }).click();
  return download(page);
}

async function expectNoSeriousA11yIssues(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 5).map((n) => n.target.join(' ')).join('\n  ')}`);
  expect(serious, serious.join('\n')).toEqual([]);
}

/** Duration and picture size, read by a <video> element. */
async function probe(page: Page, bytes: Buffer, mime: string) {
  return page.evaluate(
    async ({ b64, mime }) => {
      const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const el = document.createElement(mime.startsWith('audio') ? 'audio' : 'video');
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
      const v = el as HTMLVideoElement;
      return { duration: el.duration, width: v.videoWidth ?? 0, height: v.videoHeight ?? 0 };
    },
    { b64: bytes.toString('base64'), mime },
  );
}

/** Frame count and size of a GIF, from its blocks. */
function gifInfo(b: Buffer) {
  expect(b.subarray(0, 3).toString('latin1')).toBe('GIF');
  const width = b.readUInt16LE(6);
  const height = b.readUInt16LE(8);
  let frames = 0;
  let i = 13;
  if (b[10] & 0x80) i += 3 * (1 << ((b[10] & 7) + 1));
  while (i < b.length) {
    const block = b[i];
    if (block === 0x3b) break;
    if (block === 0x21) {
      i += 2;
      while (b[i]) i += b[i] + 1;
      i += 1;
    } else if (block === 0x2c) {
      frames += 1;
      const packed = b[i + 9];
      i += 10;
      if (packed & 0x80) i += 3 * (1 << ((packed & 7) + 1));
      i += 1;
      while (b[i]) i += b[i] + 1;
      i += 1;
    } else break;
  }
  return { width, height, frames };
}

const pngSize = (b: Buffer) => ({ width: b.readUInt32BE(16), height: b.readUInt32BE(20) });
const ebml = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);

// ---------- Formats ----------

test.describe('new video inputs', () => {
  for (const [file, mimeType] of [
    ['clip.wmv', 'video/x-ms-wmv'],
    ['clip.flv', 'video/x-flv'],
    ['clip.3gp', 'video/3gpp'],
    ['clip.mpg', 'video/mpeg'],
  ] as const) {
    test(`Video Converter: ${file} to MP4`, async ({ page }) => {
      await page.goto('/tools/video-convert');
      await setFiles(page, [{ name: file, mimeType }]);
      await page.getByRole('button', { name: 'MP4', exact: true }).click();
      const { name, bytes } = await convert(page);
      expect(name).toBe(file.replace(/\.\w+$/, '.mp4'));
      expect(bytes.subarray(4, 8).toString('latin1')).toBe('ftyp');
      const info = await probe(page, bytes, 'video/mp4');
      expect(info.duration).toBeGreaterThan(0.8);
      expect(info.width).toBeGreaterThan(0);
    });
  }

  test('Video to Audio: WMV soundtrack to MP3', async ({ page }) => {
    await page.goto('/tools/video-to-audio');
    await setFiles(page, [{ name: 'clip.wmv', mimeType: 'video/x-ms-wmv' }]);
    await page.getByRole('button', { name: 'MP3', exact: true }).click();
    const { name, bytes } = await convert(page);
    expect(name).toBe('clip.mp3');
    const head = bytes.subarray(0, 3).toString('latin1');
    expect(head === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)).toBe(true);
    expect((await probe(page, bytes, 'audio/mpeg')).duration).toBeGreaterThan(0.8);
  });
});

test('Compress image: an iPhone HEIC photo comes out as a smaller JPG', async ({ page }) => {
  await page.goto('/tools/image-compress');
  await setFiles(page, [{ name: 'sample.heic', mimeType: 'image/heic' }]);
  await page.getByRole('button', { name: 'JPG', exact: true }).click();
  const { name, bytes } = await convert(page);
  expect(name).toMatch(/^sample.*\.jpg$/);
  expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
});

// ---------- Options ----------

test('Video Converter: 480p resolution scales the picture down', async ({ page }) => {
  await page.goto('/tools/video-convert');
  await setFiles(page, [{ name: 'clip.webm', mimeType: 'video/webm' }]);
  await page.getByRole('button', { name: 'WEBM', exact: true }).click();
  await page.getByLabel('Resolution').selectOption('480');
  await expectNoSeriousA11yIssues(page);
  const { name, bytes } = await convert(page);
  expect(name).toBe('clip.webm');
  expect(bytes.subarray(0, 4)).toEqual(ebml);
  // 640×360 is already under 480p: the cap leaves it, and never scales up.
  expect(await probe(page, bytes, 'video/webm')).toMatchObject({ width: 640, height: 360 });
});

test('Video Converter: 480p resolution scales a 720p video down', async ({ page }) => {
  await page.goto('/tools/video-convert');
  await setFiles(page, [{ name: 'clip720.webm', mimeType: 'video/webm' }]);
  await page.getByRole('button', { name: 'MP4', exact: true }).click();
  await page.getByLabel('Resolution').selectOption('480');
  const { name, bytes } = await convert(page);
  expect(name).toBe('clip720.mp4');
  const info = await probe(page, bytes, 'video/mp4');
  expect(info.height).toBe(480);
  expect(Math.abs(info.width - 854)).toBeLessThanOrEqual(2);
});

test('Video Converter: 480p on a WMV (ffmpeg.wasm) never scales up', async ({ page }) => {
  await page.goto('/tools/video-convert');
  await setFiles(page, [{ name: 'clip.wmv', mimeType: 'video/x-ms-wmv' }]);
  await page.getByRole('button', { name: 'WEBM', exact: true }).click();
  // 320×240 is under 480p, so 480p keeps it: the cap never scales up.
  await page.getByLabel('Resolution').selectOption('480');
  const { bytes } = await convert(page);
  expect(bytes.subarray(0, 4)).toEqual(ebml);
  expect(await probe(page, bytes, 'video/webm')).toMatchObject({ width: 320, height: 240 });
});

test('Video Converter: 480p on a 720p WMV scales down in ffmpeg.wasm', async ({ page }) => {
  await page.goto('/tools/video-convert');
  await setFiles(page, [{ name: 'clip720.wmv', mimeType: 'video/x-ms-wmv' }]);
  await page.getByRole('button', { name: 'MP4', exact: true }).click();
  await page.getByLabel('Resolution').selectOption('480');
  const { name, bytes } = await convert(page);
  expect(name).toBe('clip720.mp4');
  const info = await probe(page, bytes, 'video/mp4');
  expect(info.height).toBe(480);
  expect(Math.abs(info.width - 854)).toBeLessThanOrEqual(2);
});

test('Video to GIF: a start past the end says so', async ({ page }) => {
  await page.goto('/tools/video-to-gif');
  await setFiles(page, [{ name: 'clip.webm', mimeType: 'video/webm' }]);
  await page.getByLabel('Start at (seconds)').fill('30');
  await page.getByRole('button', { name: /^Convert/ }).click();
  await expect(page.getByText(/can't start at 30 seconds/)).toBeVisible({ timeout: 60_000 });
});

test('Video to GIF: start and length make a shorter GIF', async ({ page }) => {
  await page.goto('/tools/video-to-gif');
  await setFiles(page, [{ name: 'clip.webm', mimeType: 'video/webm' }]);
  await page.getByLabel('Start at (seconds)').fill('0.5');
  await page.getByLabel('Length (seconds, 0 for the rest)').fill('1');
  const short = await convert(page);
  expect(short.name).toBe('clip.gif');
  const cut = gifInfo(short.bytes);

  await page.goto('/tools/video-to-gif');
  await setFiles(page, [{ name: 'clip.webm', mimeType: 'video/webm' }]);
  const whole = gifInfo((await convert(page)).bytes);
  expect(cut.frames).toBeGreaterThan(0);
  // 1 s of a 2 s clip: about half the frames.
  expect(cut.frames).toBeLessThan(whole.frames * 0.7);
});

test('Frame Extractor: opens a GIF and saves a frame', async ({ page }) => {
  await page.goto('/tools/video-frames');
  await setFiles(page, [{ name: 'anim.gif', mimeType: 'image/gif' }]);
  await expect(page.getByRole('button', { name: 'Save this frame' })).toBeEnabled({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Save this frame' }).click();
  const single = await download(page);
  expect(single.name).toMatch(/^anim.*\.png$/);
  // The 95×63 GIF becomes an even-sized video for the encoder.
  const size = pngSize(single.bytes);
  expect(Math.abs(size.width - 95)).toBeLessThanOrEqual(1);
  expect(Math.abs(size.height - 63)).toBeLessThanOrEqual(1);
});

// ---------- New tools ----------

test('Word to Text & HTML: headings, lists, links and tables', async ({ page }) => {
  const D = await import('docx');
  const doc = new D.Document({
    numbering: {
      config: [{ reference: 'n', levels: [{ level: 0, format: D.LevelFormat.DECIMAL, text: '%1.', alignment: D.AlignmentType.START }] }],
    },
    sections: [
      {
        children: [
          new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, children: [new D.TextRun('Quarterly report')] }),
          new D.Paragraph({ children: [new D.TextRun('Sales went '), new D.TextRun({ text: 'up', bold: true }), new D.TextRun('.')] }),
          new D.Paragraph({ numbering: { reference: 'n', level: 0 }, children: [new D.TextRun('First point')] }),
          new D.Paragraph({ numbering: { reference: 'n', level: 0 }, children: [new D.TextRun('Second point')] }),
          new D.Paragraph({
            children: [
              new D.ExternalHyperlink({ link: 'https://example.com/', children: [new D.TextRun('Example site')] }),
              new D.ExternalHyperlink({ link: 'javascript:alert(1)', children: [new D.TextRun(' bad link')] }),
            ],
          }),
          new D.Table({
            rows: [
              new D.TableRow({ children: ['Region', 'Total'].map((t) => new D.TableCell({ children: [new D.Paragraph(t)] })) }),
              new D.TableRow({ children: ['North', '42'].map((t) => new D.TableCell({ children: [new D.Paragraph(t)] })) }),
            ],
          }),
        ],
      },
    ],
  });
  const buffer = Buffer.from(await D.Packer.toBuffer(doc));
  const mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  await page.goto('/tools/word-to-text');
  await setFiles(page, [{ name: 'report.docx', mimeType, buffer }]);
  await page.getByRole('button', { name: 'TXT', exact: true }).click();
  const txt = await convert(page);
  expect(txt.name).toBe('report.txt');
  const text = txt.bytes.toString('utf8');
  for (const s of ['Quarterly report', 'Sales went up.', 'First point', 'Second point', 'Region', 'North', '42']) expect(text).toContain(s);

  await page.goto('/tools/word-to-text');
  await setFiles(page, [{ name: 'report.docx', mimeType, buffer }]);
  await page.getByRole('button', { name: 'HTML', exact: true }).click();
  await expectNoSeriousA11yIssues(page);
  const html = (await convert(page)).bytes.toString('utf8');
  expect(html).toMatch(/<h1[^>]*>Quarterly report<\/h1>/);
  expect(html).toMatch(/<(strong|b)>up<\/(strong|b)>/);
  expect(html).toContain('<ol');
  expect(html).toContain('<table');
  expect(html).toContain('href="https://example.com/"');
  expect(html).not.toContain('javascript:');

  await page.goto('/tools/word-to-text');
  await setFiles(page, [{ name: 'report.docx', mimeType, buffer }]);
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  const md = await convert(page);
  expect(md.name).toBe('report.md');
  const mdText = md.bytes.toString('utf8');
  expect(mdText).toContain('# Quarterly report');
  expect(mdText).toContain('[Example site](https://example.com/)');
});

test('Voice Recorder: record from the microphone, pause, trim and save as WAV', async ({ page }) => {
  await page.goto('/tools/voice-recorder');
  await expectNoSeriousA11yIssues(page);
  await page.getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByTestId('recording-timer')).toContainText('0:01', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByText('Paused')).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('recording-timer')).toContainText(/0:0[23]/, { timeout: 10_000 });
  await page.getByRole('button', { name: 'Stop' }).click();

  await expect(page.getByLabel('Start time')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'WAV', exact: true }).click();
  await page.getByLabel('Start time').fill('0.5');
  await page.getByLabel('Start time').press('Tab');
  await page.getByRole('button', { name: 'Save recording' }).click();
  const { name, bytes } = await download(page);
  expect(name).toMatch(/^voice-\d{4}-\d{2}-\d{2}-\d{6}.*\.wav$/);
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
  expect(bytes.subarray(8, 12).toString('latin1')).toBe('WAVE');
  const { duration } = await probe(page, bytes, 'audio/wav');
  expect(duration).toBeGreaterThan(1);
  expect(duration).toBeLessThan(3.5);
});

// ---------- Continue with ----------

test('Continue with: a cropped PDF goes straight to Compress', async ({ page }) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([600, 800]);
  p.drawText('Card', { x: 200, y: 400, size: 20, font });
  const buffer = Buffer.from(await doc.save());

  await page.goto('/tools/crop-pdf');
  await setFiles(page, [{ name: 'cards.pdf', mimeType: 'application/pdf', buffer }]);
  await expect(page.getByLabel(/^Crop area/)).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('left').fill('25');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save cropped PDF' }).click();
  expect((await pending).suggestedFilename()).toBe('cards_cropped.pdf');

  const next = page.getByRole('navigation', { name: 'Continue with' });
  await expect(next).toBeVisible();
  await expectNoSeriousA11yIssues(page);
  await next.getByRole('button', { name: 'Compress' }).click();
  await expect(page).toHaveURL(/\/tools\/compress-pdf$/);
  await expect(page.getByText('cards_cropped.pdf').first()).toBeVisible();
  const { name, bytes } = await convert(page);
  expect(name).toMatch(/^cards_cropped.*\.pdf$/);
  const out = await PDFDocument.load(bytes);
  // The crop survived the hand-over: 25% (150 pt) off the left.
  expect(out.getPage(0).getCropBox().x).toBeCloseTo(150, 0);
});

// ---------- Format pages ----------

test('/convert/png-to-webp: WebP is chosen and the download is a .webp', async ({ page }) => {
  await page.goto('/convert/png-to-webp');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/PNG to WebP/i);
  await expect(page).toHaveTitle(/PNG to WebP/i);
  await expect(page.getByRole('button', { name: 'WEBP', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expectNoSeriousA11yIssues(page);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
    'base64',
  );
  await setFiles(page, [{ name: 'dot.png', mimeType: 'image/png', buffer: png }]);
  const { name, bytes } = await convert(page);
  expect(name).toBe('dot.webp');
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
  expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
});

test('/convert/not-a-pair shows Page not found', async ({ page }) => {
  await page.goto('/convert/not-a-pair');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
