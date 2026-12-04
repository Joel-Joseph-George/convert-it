import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

/**
 * Trim Video, Compress Video and Trim Audio (issue #64), all in the browser.
 * Outputs are checked by loading them back into a media element in the page.
 */

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);

async function openTool(page: Page, toolId: string, file: string, mimeType: string, buffer?: Buffer) {
  await page.goto(`/tools/${toolId}`);
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: file, mimeType, buffer: buffer ?? (await readFile(fixture(file))) });
}

async function download(page: Page) {
  const button = page.getByRole('button', { name: 'Download', exact: true });
  await expect(button).toBeVisible({ timeout: 90_000 });
  const pending = page.waitForEvent('download');
  await button.click();
  const d = await pending;
  const path = await d.path();
  if (!path) throw new Error('Download missing');
  return { name: d.suggestedFilename(), bytes: await readFile(path) };
}

/** Load bytes into a <video> or <audio> element and read duration and size. */
async function probe(page: Page, bytes: Buffer, mime: string) {
  return page.evaluate(
    async ({ b64, mime }) => {
      const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const el = document.createElement(mime.startsWith('video') ? 'video' : 'audio') as HTMLVideoElement;
      el.preload = 'auto';
      el.src = URL.createObjectURL(new Blob([data], { type: mime }));
      await new Promise<void>((resolve, reject) => {
        el.onloadedmetadata = () => resolve();
        el.onerror = () => reject(new Error('could not load output'));
      });
      // WebM without a duration header reports Infinity until it has been read to the end.
      if (!Number.isFinite(el.duration)) {
        el.currentTime = 1e9;
        await new Promise((r) => (el.ondurationchange = r));
      }
      return { duration: el.duration, width: el.videoWidth ?? 0, height: el.videoHeight ?? 0 };
    },
    { b64: bytes.toString('base64'), mime }
  );
}

async function setTimes(page: Page, start: string, end: string) {
  const startBox = page.getByLabel('Start time');
  await startBox.fill(start);
  await startBox.press('Enter');
  const endBox = page.getByLabel('End time');
  await endBox.fill(end);
  await endBox.press('Enter');
}

async function expectNoSeriousA11yIssues(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 5).map((n) => n.target.join(' ')).join('\n  ')}`);
  expect(serious, serious.join('\n')).toEqual([]);
}

test('Trim Video: exact cut gives the selected length, same container', async ({ page }) => {
  await openTool(page, 'trim-video', 'clip.webm', 'video/webm');
  await expect(page.getByRole('slider', { name: 'End of selection' })).toBeVisible({ timeout: 30_000 });
  await setTimes(page, '0.5', '1.5');
  await expect(page.getByTestId('selection-length')).toHaveText('0:01.00');
  await page.getByRole('button', { name: 'Exact cut' }).click();
  await page.getByRole('button', { name: 'Trim video', exact: true }).click();
  const { name, bytes } = await download(page);
  expect(name).toBe('clip-trimmed.webm');
  expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  const out = await probe(page, bytes, 'video/webm');
  expect(out.duration).toBeGreaterThan(0.85);
  expect(out.duration).toBeLessThan(1.2);
  expect(out.width).toBe(640);
});

test('Trim Video: fast cut copies from the keyframe, sliders work with the keyboard', async ({ page }) => {
  await openTool(page, 'trim-video', 'clip.webm', 'video/webm');
  const end = page.getByRole('slider', { name: 'End of selection' });
  await expect(end).toBeVisible({ timeout: 30_000 });
  await expect(end).toHaveAttribute('aria-valuenow', '2');
  await end.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(end).toHaveAttribute('aria-valuenow', '1.9');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(end).toHaveAttribute('aria-valuenow', '0.9');
  await expect(end).toHaveAttribute('aria-valuetext', '0.9 seconds');
  const start = page.getByRole('slider', { name: 'Start of selection' });
  await start.focus();
  await page.keyboard.press('ArrowRight');
  await expect(start).toHaveAttribute('aria-valuenow', '0.1');
  // The clip's only keyframe is at 0, so the fast cut starts there and says so.
  await expect(page.getByText(/nearest keyframe is 0.10 s before your start/)).toBeVisible();
  await expectNoSeriousA11yIssues(page);

  await page.getByRole('button', { name: 'Trim video', exact: true }).click();
  const { bytes } = await download(page);
  const out = await probe(page, bytes, 'video/webm');
  expect(out.duration).toBeGreaterThan(0.75);
  expect(out.duration).toBeLessThan(1.1);
});

test('Trim Audio: waveform, fades and WAV output of the selected length', async ({ page }) => {
  await openTool(page, 'trim-audio', 'tone.wav', 'audio/wav');
  await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
  await setTimes(page, '0.2', '0.7');
  await page.getByLabel('Fade in').fill('0.1');
  await page.getByLabel('Fade out').fill('0.1');
  await expectNoSeriousA11yIssues(page);
  await page.getByRole('button', { name: 'Trim audio', exact: true }).click();
  const { name, bytes } = await download(page);
  expect(name).toBe('tone-trimmed.wav');
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
  const out = await probe(page, bytes, 'audio/wav');
  expect(out.duration).toBeGreaterThan(0.45);
  expect(out.duration).toBeLessThan(0.55);
  // The fade in starts from silence: the first 16-bit samples of the data chunk are near zero.
  const data = bytes.indexOf('data', 12, 'latin1') + 8;
  expect(data).toBeGreaterThan(8);
  expect(Math.abs(bytes.readInt16LE(data))).toBeLessThan(500);
  expect(Math.abs(bytes.readInt16LE(data + 2))).toBeLessThan(500);
});

test('Trim Audio: MP3 output', async ({ page }) => {
  await openTool(page, 'trim-audio', 'tone.wav', 'audio/wav');
  await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
  await setTimes(page, '0', '0.5');
  await page.getByRole('button', { name: 'MP3', exact: true }).click();
  await page.getByRole('button', { name: 'Trim audio', exact: true }).click();
  const { name, bytes } = await download(page);
  expect(name).toBe('tone-trimmed.mp3');
  const out = await probe(page, bytes, 'audio/mpeg');
  expect(out.duration).toBeGreaterThan(0.4);
  expect(out.duration).toBeLessThan(0.65);
});

test('Compress Video: stays under the target size without sound', async ({ page }) => {
  await openTool(page, 'compress-video', 'clip.webm', 'video/webm');
  await expect(page.getByTestId('source-info')).toContainText('640 × 360', { timeout: 30_000 });
  await page.getByLabel('Keep it under').fill('0.03');
  await page.getByLabel('Remove the sound').check();
  await expect(page.getByTestId('estimate')).toContainText('KB');
  await expectNoSeriousA11yIssues(page);
  await page.getByRole('button', { name: 'Compress video', exact: true }).click();
  const { name, bytes } = await download(page);
  expect(name).toBe('clip-compressed.webm');
  expect(bytes.length).toBeLessThan(0.03 * 1024 * 1024);
  const out = await probe(page, bytes, 'video/webm');
  expect(out.width).toBe(640);
  expect(out.duration).toBeGreaterThan(1.8);
});

test('Compress Video: resolution cap', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/tools/compress-video');
  // A 1280×720 video recorded from a canvas in the page, so there is something to scale down.
  const b64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d canvas');
    const stream = canvas.captureStream(24);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise((r) => (recorder.onstop = r));
    recorder.start();
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const draw = () => {
        const t = performance.now() - t0;
        g.fillStyle = `hsl(${(t / 5) % 360} 60% 50%)`;
        g.fillRect(0, 0, 1280, 720);
        g.fillStyle = '#fff';
        g.fillRect((t / 2) % 1280, 300, 120, 120);
        if (t < 1200) requestAnimationFrame(draw);
        else resolve();
      };
      draw();
    });
    recorder.stop();
    await done;
    const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let s = '';
    for (const byte of buf) s += String.fromCharCode(byte);
    return btoa(s);
  });
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'big.webm', mimeType: 'video/webm', buffer: Buffer.from(b64, 'base64') });
  await expect(page.getByTestId('source-info')).toContainText('1280 × 720', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Quality', exact: true }).click();
  await page.getByRole('button', { name: 'Small', exact: true }).click();
  await page.getByRole('button', { name: '480p' }).click();
  await expect(page.getByTestId('output-size')).toHaveText('854 × 480');
  await page.getByRole('button', { name: 'Compress video', exact: true }).click();
  const { bytes } = await download(page);
  const out = await probe(page, bytes, 'video/webm');
  expect(out.height).toBe(480);
  expect(out.width).toBe(854);
});

for (const [toolId, file, mime] of [
  ['trim-video', 'clip.webm', 'video/webm'],
  ['trim-audio', 'tone.wav', 'audio/wav'],
  ['compress-video', 'clip.webm', 'video/webm'],
] as const) {
  test(`${toolId} has no serious accessibility issues (dark, file open)`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('convertit_theme', 'dark'));
    await openTool(page, toolId, file, mime);
    await expect(page.getByRole('button', { name: /^(Trim|Compress) (video|audio)$/ })).toBeEnabled({ timeout: 30_000 });
    await expectNoSeriousA11yIssues(page);
  });
}
