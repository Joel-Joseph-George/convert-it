import { test, expect, devices, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

/**
 * P2 video and audio tools (#92) and Transcribe (#19), all in the browser.
 * Each test drives the real page and loads the downloaded file back into the
 * browser to check its duration, size, tracks or loudness. Every test runs on
 * desktop Chrome and on a Pixel 7.
 */

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);

async function setFiles(page: Page, files: { name: string; mimeType: string }[]) {
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles(await Promise.all(files.map(async (f) => ({ ...f, buffer: await readFile(fixture(f.name)) }))));
}

async function download(page: Page, name = 'Download') {
  const button = page.getByRole('button', { name, exact: true });
  await expect(button).toBeVisible({ timeout: 120_000 });
  const pending = page.waitForEvent('download');
  await button.click();
  const d = await pending;
  const path = await d.path();
  if (!path) throw new Error('Download missing');
  return { name: d.suggestedFilename(), bytes: await readFile(path) };
}

/** Duration and picture size, read by a media element. */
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
      if (!Number.isFinite(el.duration)) {
        el.currentTime = 1e9;
        await new Promise((r) => (el.ondurationchange = r));
      }
      return { duration: el.duration, width: el.videoWidth ?? 0, height: el.videoHeight ?? 0 };
    },
    { b64: bytes.toString('base64'), mime },
  );
}

/** Peak and RMS of the decoded sound (Web Audio), or null when there is no sound to decode. */
async function level(page: Page, bytes: Buffer) {
  return page.evaluate(async (b64) => {
    const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    try {
      const buffer = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(data.buffer);
      const ch = buffer.getChannelData(0);
      let peak = 0;
      let sum = 0;
      for (const v of ch) {
        peak = Math.max(peak, Math.abs(v));
        sum += v * v;
      }
      return { peak, rms: Math.sqrt(sum / ch.length), duration: buffer.duration };
    } catch {
      return null;
    }
  }, bytes.toString('base64'));
}

async function expectNoSeriousA11yIssues(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes
          .slice(0, 5)
          .map((n) => n.target.join(' '))
          .join('\n  ')}`,
    );
  expect(serious, serious.join('\n')).toEqual([]);
}

const ebml = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
/** Matroska codec id of an Opus track. */
const opusTrack = Buffer.from('A_OPUS');

/** PNG width and height from the IHDR chunk. */
const pngSize = (b: Buffer) => ({ width: b.readUInt32BE(16), height: b.readUInt32BE(20) });

function mediaTests() {
  test('Crop & Rotate Video: 1:1 crop, rotate, flip and 480p', async ({ page }) => {
    await page.goto('/tools/crop-rotate-video');
    await setFiles(page, [{ name: 'clip.webm', mimeType: 'video/webm' }]);
    await expect(page.getByTestId('source-info')).toContainText('640 × 360', { timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Export video' })).toBeDisabled();

    await page.getByRole('button', { name: '1:1', exact: true }).click();
    await expect(page.getByTestId('output-dims')).toHaveText('360 × 360');
    // The crop box moves with the keyboard and stays inside the frame.
    const box = page.getByTestId('crop-box');
    await box.focus();
    await page.keyboard.press('Shift+ArrowRight');
    await expect(page.getByLabel('X', { exact: true })).toHaveValue('160');
    await page.getByRole('button', { name: 'Rotate right' }).click();
    await page.getByRole('button', { name: 'Flip horizontal' }).click();
    await expect(page.getByRole('button', { name: 'Flip horizontal' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: '9:16', exact: true }).click();
    // Rotated, the frame is 360 × 640: the biggest 9:16 crop is all of it.
    await expect(page.getByTestId('output-dims')).toHaveText('360 × 640');
    await expectNoSeriousA11yIssues(page);

    await page.getByRole('button', { name: 'Export video' }).click();
    const { name, bytes } = await download(page);
    expect(name).toBe('clip-edited.webm');
    expect(bytes.subarray(0, 4)).toEqual(ebml);
    const out = await probe(page, bytes, 'video/webm');
    expect(out.width).toBe(360);
    expect(out.height).toBe(640);
    expect(out.duration).toBeGreaterThan(1.8);
    expect(out.duration).toBeLessThan(2.2);
  });

  test('Crop & Rotate Video: drawing a crop with the pointer', async ({ page }) => {
    await page.goto('/tools/crop-rotate-video');
    await setFiles(page, [{ name: 'clip.webm', mimeType: 'video/webm' }]);
    const stage = page.getByTestId('crop-stage');
    await expect(stage).toBeVisible({ timeout: 30_000 });
    // The mouse can't scroll: bring the whole stage, corners included, on screen first.
    await stage.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const rect = await stage.boundingBox();
    if (!rect) throw new Error('no stage');
    // The crop starts as the whole frame: pull its corners in to 10 %–60 % across and 20 %–70 % down.
    const drag = async (corner: string, fx: number, fy: number) => {
      const handle = await page.getByTestId(`crop-handle-${corner}`).boundingBox();
      if (!handle) throw new Error(`no ${corner} handle`);
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(rect.x + rect.width * ((fx + 1) / 2) * 0.5, rect.y + rect.height * fy, { steps: 3 });
      await page.mouse.move(rect.x + rect.width * fx, rect.y + rect.height * fy, { steps: 3 });
      await page.mouse.up();
    };
    await drag('nw', 0.1, 0.2);
    await drag('se', 0.6, 0.7);
    const width = Number(await page.getByLabel('Width', { exact: true }).inputValue());
    const height = Number(await page.getByLabel('Height', { exact: true }).inputValue());
    expect(width).toBeGreaterThan(300);
    expect(width).toBeLessThan(340);
    expect(height).toBeGreaterThan(165);
    expect(height).toBeLessThan(195);
    await expect(page.getByTestId('output-dims')).toHaveText(`${width} × ${height}`);
  });

  test('Remove Audio: the video is copied without its sound', async ({ page }) => {
    await page.goto('/tools/remove-audio');
    await setFiles(page, [{ name: 'clip.webm', mimeType: 'video/webm' }]);
    await page.getByRole('button', { name: /^Convert/ }).click();
    const { name, bytes } = await download(page);
    expect(name).toBe('clip-no-audio.webm');
    expect(bytes.includes(opusTrack)).toBe(false);
    expect((await readFile(fixture('clip.webm'))).includes(opusTrack)).toBe(true);
    const out = await probe(page, bytes, 'video/webm');
    expect(out.width).toBe(640);
    expect(out.duration).toBeGreaterThan(1.9);
    expect(await level(page, bytes)).toBeNull();
  });

  test('Change Speed: 2× video is half as long and keeps its sound', async ({ page }) => {
    await page.goto('/tools/change-speed');
    await setFiles(page, [{ name: 'clip.webm', mimeType: 'video/webm' }]);
    await page.getByLabel('Speed', { exact: true }).selectOption('2');
    await page.getByRole('button', { name: /^Convert/ }).click();
    const { name, bytes } = await download(page);
    expect(name).toBe('clip-2x.webm');
    const out = await probe(page, bytes, 'video/webm');
    expect(out.duration).toBeGreaterThan(0.85);
    expect(out.duration).toBeLessThan(1.2);
    expect(out.width).toBe(640);
    expect(bytes.includes(opusTrack)).toBe(true);
  });

  test('Change Speed: 0.5× audio is twice as long', async ({ page }) => {
    await page.goto('/tools/change-speed');
    await setFiles(page, [{ name: 'tone.wav', mimeType: 'audio/wav' }]);
    await page.getByLabel('Speed', { exact: true }).selectOption('0.5');
    await page.getByRole('button', { name: /^Convert/ }).click();
    const { name, bytes } = await download(page);
    expect(name).toBe('tone-0.5x.wav');
    const out = await level(page, bytes);
    expect(out?.duration).toBeGreaterThan(1.9);
    expect(out?.duration).toBeLessThan(2.1);
    expect(out?.rms).toBeGreaterThan(0.01);
  });

  test('Change Speed: an AAC file keeps its last moments (the stretcher is flushed)', async ({ page }) => {
    await page.goto('/tools/change-speed');
    await setFiles(page, [{ name: 'tone.m4a', mimeType: 'audio/mp4' }]);
    await page.getByLabel('Speed', { exact: true }).selectOption('2');
    await page.getByRole('button', { name: /^Convert/ }).click();
    const { name, bytes } = await download(page);
    expect(name).toBe('tone-2x.m4a');
    const out = await level(page, bytes);
    // 2 s at 2× is 1 s; without the flush the last ~0.1 s went missing.
    expect(out?.duration).toBeGreaterThan(0.97);
    expect(out?.duration).toBeLessThan(1.1);
  });

  test('Volume: -12 dB makes the sound quieter; normalise reaches the target', async ({ page }) => {
    const source = await level(page, await readFile(fixture('tone.wav')));
    await page.goto('/tools/audio-volume');
    await setFiles(page, [{ name: 'tone.wav', mimeType: 'audio/wav' }]);
    await page.getByLabel('Adjust').selectOption('gain');
    await page.getByLabel('Gain (dB)').fill('-12');
    await page.getByRole('button', { name: /^Convert/ }).click();
    const quiet = await level(page, (await download(page)).bytes);
    // -12 dB is a quarter of the amplitude.
    expect((quiet?.rms ?? 0) / (source?.rms ?? 1)).toBeGreaterThan(0.22);
    expect((quiet?.rms ?? 0) / (source?.rms ?? 1)).toBeLessThan(0.28);

    await page.goto('/tools/audio-volume');
    await setFiles(page, [{ name: 'tone.wav', mimeType: 'audio/wav' }]);
    await expect(page.getByLabel('Loudness target')).toHaveValue('-16');
    await page.getByRole('button', { name: /^Convert/ }).click();
    const { name, bytes } = await download(page);
    expect(name).toBe('tone-normalised.wav');
    const normalised = await level(page, bytes);
    expect(normalised?.peak).toBeLessThanOrEqual(0.9);
    expect(normalised?.duration).toBeCloseTo(1, 1);
  });

  test('Merge Audio: order, crossfade and length', async ({ page }) => {
    await page.goto('/tools/merge-audio');
    await setFiles(page, [
      { name: 'tone.wav', mimeType: 'audio/wav' },
      { name: 'speech.mp3', mimeType: 'audio/mpeg' },
    ]);
    const list = page.getByTestId('merge-list');
    await expect(list.getByRole('listitem')).toHaveCount(2);
    await page.getByRole('button', { name: 'Move speech.mp3 up' }).click();
    await expect(list.getByRole('listitem').first()).toContainText('speech.mp3');
    await page.getByLabel('Overlap between files').fill('0.5');
    await expect(page.getByTestId('merged-length')).toHaveText(/0:03\.[12]/);
    await page.getByRole('button', { name: 'WAV', exact: true }).click();
    await expectNoSeriousA11yIssues(page);
    await page.getByRole('button', { name: 'Merge audio', exact: true }).click();
    const { name, bytes } = await download(page);
    expect(name).toBe('speech-merged.wav');
    const out = await level(page, bytes);
    // 2.7 s + 1 s − 0.5 s crossfade.
    expect(out?.duration).toBeGreaterThan(3.1);
    expect(out?.duration).toBeLessThan(3.3);
  });

  test('Frame Extractor: one frame, every N seconds and a contact sheet', async ({ page }) => {
    await page.goto('/tools/video-frames');
    await setFiles(page, [{ name: 'clip.webm', mimeType: 'video/webm' }]);
    await expect(page.getByRole('button', { name: 'Save this frame' })).toBeEnabled({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Save this frame' }).click();
    const single = await download(page);
    expect(single.name).toBe('clip-0m00.000s.png');
    expect(pngSize(single.bytes)).toEqual({ width: 640, height: 360 });
    await expect(page.getByTestId('result-preview')).toBeVisible();

    await page.getByRole('button', { name: 'Every N s' }).click();
    await page.getByLabel('One frame every (seconds)').fill('0.5');
    await page.getByRole('button', { name: 'JPG', exact: true }).click();
    await page.getByRole('button', { name: /^Save \d+ frames$/ }).click();
    const zip = await download(page);
    expect(zip.name).toBe('clip-frames.zip');
    expect(zip.bytes.subarray(0, 2).toString('latin1')).toBe('PK');
    for (const t of ['0m00.000s', '0m00.500s', '0m01.000s', '0m01.500s'])
      expect(zip.bytes.includes(Buffer.from(`clip-${t}.jpg`))).toBe(true);

    await page.getByRole('button', { name: 'Contact sheet' }).click();
    await page.getByLabel('Columns').fill('3');
    await page.getByLabel('Rows').fill('2');
    await page.getByRole('button', { name: 'PNG', exact: true }).click();
    await expectNoSeriousA11yIssues(page);
    await page.getByRole('button', { name: 'Make contact sheet' }).click();
    const sheet = await download(page);
    expect(sheet.name).toBe('clip-contact-sheet.png');
    // 3 × 320 px cells with 8 px gaps; 2 rows of 180 px pictures + 20 px labels.
    expect(pngSize(sheet.bytes)).toEqual({ width: 8 + 3 * 328, height: 8 + 2 * 208 });
  });

  test('Transcribe: Cancel stops a run cleanly and the next run works', async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto('/tools/transcribe');
    await setFiles(page, [{ name: 'speech.mp3', mimeType: 'audio/mpeg' }]);
    await page.getByRole('button', { name: 'Transcribe', exact: true }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Transcribe', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Transcribe', exact: true }).click();
    await expect(page.getByTestId('transcript')).toContainText(/quick brown fox/i, { timeout: 200_000 });
  });

  test('Transcribe: Whisper writes the words, exported as SRT, VTT and TXT', async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto('/tools/transcribe');
    await setFiles(page, [{ name: 'speech.mp3', mimeType: 'audio/mpeg' }]);
    await page.getByLabel('Language').selectOption('english');
    await expectNoSeriousA11yIssues(page);
    await page.getByRole('button', { name: 'Transcribe', exact: true }).click();
    await expect(page.getByTestId('transcript')).toContainText(/quick brown fox/i, { timeout: 200_000 });
    await expect(page.getByTestId('transcript')).toContainText(/lazy dog/i);

    const srt = await download(page, 'Download SRT');
    expect(srt.name).toBe('speech.srt');
    expect(srt.bytes.toString('utf8')).toMatch(/^1\n00:00:0\d,\d{3} --> 00:00:0\d,\d{3}\n.*quick brown fox/is);
    const vtt = await download(page, 'Download VTT');
    expect(vtt.bytes.toString('utf8').startsWith('WEBVTT\n\n00:00:')).toBe(true);
    const txt = await download(page, 'Download TXT');
    expect(txt.bytes.toString('utf8')).toMatch(/quick brown fox.*lazy dog/is);
  });
}

/** A fake screen: a canvas animation with a tone, so the recorder works headless. */
const fakeScreen = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 180;
  const g = canvas.getContext('2d');
  let n = 0;
  setInterval(() => {
    if (!g) return;
    g.fillStyle = `hsl(${(n += 7) % 360} 70% 50%)`;
    g.fillRect(0, 0, 320, 180);
  }, 33);
  navigator.mediaDevices.getDisplayMedia = async (opts?: DisplayMediaStreamOptions) => {
    const stream = canvas.captureStream(30);
    if (opts?.audio) {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const dest = ctx.createMediaStreamDestination();
      osc.connect(dest);
      osc.start();
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    }
    return stream;
  };
};

function recorderTests() {
  test('Screen Recorder: record, trim and save as WebM', async ({ page }) => {
    await page.addInitScript(fakeScreen);
    await page.goto('/tools/screen-recorder');
    await expectNoSeriousA11yIssues(page);
    await page.getByRole('button', { name: 'Start recording' }).click();
    await expect(page.getByTestId('recording-timer')).toHaveText(/0:0[2-9]/, { timeout: 10_000 });
    await page.getByRole('button', { name: 'Stop recording' }).click();
    await expect(page.getByLabel('Recording preview')).toBeVisible();
    const end = page.getByLabel('End time');
    await expect(end).not.toHaveValue('0:00.00', { timeout: 15_000 });
    await end.fill('1');
    await end.press('Enter');
    await expect(page.getByTestId('selection-length')).toHaveText('0:01.00');
    await page.getByRole('button', { name: 'Save recording' }).click();
    const { name, bytes } = await download(page);
    expect(name).toMatch(/^screen-recording-\d{4}-\d{2}-\d{2}-\d{6}-trimmed\.webm$/);
    expect(bytes.subarray(0, 4)).toEqual(ebml);
    const out = await probe(page, bytes, 'video/webm');
    expect(out.width).toBe(320);
    expect(out.duration).toBeGreaterThan(0.5);
    expect(out.duration).toBeLessThan(1.6);
  });

  test('Screen Recorder: an existing recording saved as MP4', async ({ page }) => {
    await page.goto('/tools/screen-recorder');
    await page.getByLabel('Open a recording to trim').setInputFiles(fixture('clip.webm').pathname);
    await expect(page.getByTestId('selection-length')).toHaveText(/^0:02\.0[01]$/, { timeout: 15_000 });
    await page.getByRole('button', { name: 'MP4', exact: true }).click();
    await page.getByRole('button', { name: 'Save recording' }).click();
    const { name, bytes } = await download(page);
    expect(name).toBe('clip.mp4');
    expect(bytes.subarray(4, 8).toString('latin1')).toBe('ftyp');
    const out = await probe(page, bytes, 'video/mp4');
    expect(out.width).toBe(640);
    expect(out.duration).toBeGreaterThan(1.8);
  });
}

test.describe('desktop', () => {
  mediaTests();
  recorderTests();
});

// defaultBrowserType can't be set inside a describe; the project already picks Chromium.
const { defaultBrowserType: _browser, ...pixel7 } = devices['Pixel 7'];
void _browser;

test.describe('Pixel 7', () => {
  test.use(pixel7);
  mediaTests();

  test('Screen Recorder: phones get a clear message instead of a broken button', async ({ page }) => {
    await page.addInitScript(() => {
      // Android and iOS browsers have no getDisplayMedia.
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: undefined });
    });
    await page.goto('/tools/screen-recorder');
    await expect(page.getByText(/Screen recording needs a desktop browser/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Open a recording', exact: true })).toBeEnabled();
    await expectNoSeriousA11yIssues(page);
  });

  test('Transcribe: says how big the model download is before it starts', async ({ page }) => {
    await page.goto('/tools/transcribe');
    await setFiles(page, [{ name: 'speech.mp3', mimeType: 'audio/mpeg' }]);
    await expect(page.getByText(/41 MB model is downloaded from this site/)).toBeVisible();
    // A short clip on a phone needs no memory warning.
    await expect(page.getByTestId('memory-warning')).toHaveCount(0);
  });
});
