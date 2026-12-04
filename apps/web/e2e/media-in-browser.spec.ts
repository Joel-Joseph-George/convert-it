import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/**
 * Audio and video tools run in the browser with Mediabunny (WebCodecs), and
 * fall back to ffmpeg.wasm only for what the browser can't do. Each test checks
 * the downloaded file's header and whether the 32 MB ffmpeg core was fetched.
 */

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);

async function convert(page: Page, toolId: string, file: string, mimeType: string, format?: string) {
  const ffmpegRequests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('ffmpeg-core')) ffmpegRequests.push(r.url());
  });
  await page.goto(`/tools/${toolId}`);
  await page.locator('input[type=file]').setInputFiles({ name: file, mimeType, buffer: await readFile(fixture(file)) });
  if (format) await page.getByRole('button', { name: format, exact: true }).click();
  await page.getByRole('button', { name: /^Convert/ }).click();
  const button = page.getByRole('button', { name: 'Download', exact: true });
  await expect(button).toBeVisible({ timeout: 90_000 });
  const pending = page.waitForEvent('download');
  await button.click();
  const download = await pending;
  const path = await download.path();
  if (!path) throw new Error('Download missing');
  return { name: download.suggestedFilename(), bytes: await readFile(path), usedFfmpeg: ffmpegRequests.length > 0 };
}

const ascii = (bytes: Buffer, start: number, end: number) => bytes.subarray(start, end).toString('latin1');

test('Audio Converter: WAV to MP3 without ffmpeg.wasm', async ({ page }) => {
  const { name, bytes, usedFfmpeg } = await convert(page, 'audio-convert', 'tone.wav', 'audio/wav', 'MP3');
  expect(name).toBe('tone.mp3');
  // An MP3 starts with an ID3 tag or an MPEG frame sync (11 set bits).
  expect(ascii(bytes, 0, 3) === 'ID3' || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0)).toBe(true);
  expect(usedFfmpeg).toBe(false);
});

test('Audio Converter: WAV to OGG is Ogg Opus', async ({ page }) => {
  const { name, bytes, usedFfmpeg } = await convert(page, 'audio-convert', 'tone.wav', 'audio/wav', 'OGG');
  expect(name).toBe('tone.ogg');
  expect(ascii(bytes, 0, 4)).toBe('OggS');
  expect(bytes.includes(Buffer.from('OpusHead'))).toBe(true);
  expect(usedFfmpeg).toBe(false);
});

test('Audio Converter: WAV to FLAC', async ({ page }) => {
  const { bytes, usedFfmpeg } = await convert(page, 'audio-convert', 'tone.wav', 'audio/wav', 'FLAC');
  expect(ascii(bytes, 0, 4)).toBe('fLaC');
  expect(usedFfmpeg).toBe(false);
});

test('Video Converter: WebM to WebM without ffmpeg.wasm', async ({ page }) => {
  const { name, bytes, usedFfmpeg } = await convert(page, 'video-convert', 'clip.webm', 'video/webm', 'WEBM');
  expect(name).toBe('clip.webm');
  expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  expect(usedFfmpeg).toBe(false);
});

test('Video to GIF: frames at the chosen width', async ({ page }) => {
  const { name, bytes, usedFfmpeg } = await convert(page, 'video-to-gif', 'clip.webm', 'video/webm');
  expect(name).toBe('clip.gif');
  expect(ascii(bytes, 0, 6)).toBe('GIF89a');
  // Logical screen width and height, little-endian: 640×360 scaled to the 480 px default.
  expect(bytes.readUInt16LE(6)).toBe(480);
  expect(bytes.readUInt16LE(8)).toBe(270);
  expect(usedFfmpeg).toBe(false);
});

test('Video to Audio: WebM to WAV', async ({ page }) => {
  const { name, bytes, usedFfmpeg } = await convert(page, 'video-to-audio', 'clip.webm', 'video/webm', 'WAV');
  expect(name).toBe('clip.wav');
  expect(ascii(bytes, 0, 4)).toBe('RIFF');
  expect(ascii(bytes, 8, 12)).toBe('WAVE');
  expect(usedFfmpeg).toBe(false);
});

test('Video Converter: AVI falls back to ffmpeg.wasm', async ({ page }) => {
  test.setTimeout(180_000);
  const { name, bytes, usedFfmpeg } = await convert(page, 'video-convert', 'clip.avi', 'video/x-msvideo', 'WEBM');
  expect(name).toBe('clip.webm');
  expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  expect(usedFfmpeg).toBe(true);
});
