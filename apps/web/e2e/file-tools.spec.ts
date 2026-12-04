import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { strToU8, unzipSync, zipSync } from 'fflate';

/** Files and utilities (#68): ZIP, checksums, QR codes and Base64, all in the page. */

test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, (route) => route.abort());
});

async function expectNoSeriousA11yIssues(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 5).map((n) => n.target.join(' ')).join('\n  ')}`);
  expect(serious, serious.join('\n')).toEqual([]);
}

async function downloadBytes(page: Page, click: () => Promise<void>): Promise<{ name: string; bytes: Buffer }> {
  const pending = page.waitForEvent('download');
  await click();
  const download = await pending;
  return { name: download.suggestedFilename(), bytes: await readFile((await download.path()) ?? '') };
}

test('Create ZIP: several files in, one ZIP out', async ({ page }) => {
  await page.goto('/tools/create-zip');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create ZIP');
  await page.locator('input[type=file]').first().setInputFiles([
    { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('alpha') },
    { name: 'b.csv', mimeType: 'text/csv', buffer: Buffer.from('x,y\n1,2') },
  ]);
  await expect(page.getByText('files.zip')).toBeVisible();
  const { name, bytes } = await downloadBytes(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
  expect(name).toBe('files.zip');
  const entries = unzipSync(new Uint8Array(bytes));
  expect(Object.keys(entries)).toEqual(['a.txt', 'b.csv']);
  expect(Buffer.from(entries['a.txt'] ?? []).toString()).toBe('alpha');
  await expectNoSeriousA11yIssues(page);
});

test('Extract ZIP: lists entries and downloads a file', async ({ page }) => {
  await page.goto('/tools/extract-zip');
  const zip = zipSync({ 'notes/hello.txt': strToU8('hi there'), 'data.json': strToU8('{"a":1}') });
  await page.locator('input[type=file]').first().setInputFiles({ name: 'pack.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await expect(page.getByText(/^2 files/)).toBeVisible();
  const contents = page.getByRole('region', { name: 'Contents' });
  await expect(contents.getByRole('cell', { name: 'notes/hello.txt' })).toBeVisible();
  // Downloads follow the archive order: notes/hello.txt first.
  const { name, bytes } = await downloadBytes(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
  expect(name).toBe('hello.txt');
  expect(bytes.toString()).toBe('hi there');
  await expectNoSeriousA11yIssues(page);
});

test('File hash: SHA-256 of a file and the expected-hash check', async ({ page }) => {
  await page.goto('/tools/file-hash');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'abc.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') });
  await expect(page.getByRole('region', { name: 'SHA-256' }).locator('pre')).toHaveText(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
  await expect(page.getByRole('region', { name: 'SHA-1' }).locator('pre')).toHaveText('a9993e364706816aba3e25717850c26c9cd0d89d');
  await page.getByLabel('Expected hash (optional)').fill('BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD');
  await expect(page.getByText(/^Match: the SHA-256 of abc\.txt/)).toBeVisible();
  await page.getByLabel('Expected hash (optional)').fill('deadbeef');
  await expect(page.getByRole('alert')).toContainText('No match');
  await expectNoSeriousA11yIssues(page);
});

test('QR code: text and Wi-Fi codes as PNG and SVG', async ({ page }) => {
  await page.goto('/tools/qr-code');
  await page.getByLabel('Text', { exact: true }).fill('https://example.com');
  await expect(page.getByRole('img', { name: 'QR code for the text' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Encoded text' }).locator('pre')).toHaveText('https://example.com');

  const png = await downloadBytes(page, () => page.getByRole('button', { name: 'Download QR code' }).click());
  expect(png.name).toBe('qr-code.png');
  expect(png.bytes.subarray(1, 4).toString()).toBe('PNG');
  const svg = await downloadBytes(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
  expect(svg.name).toBe('qr-code.svg');
  expect(svg.bytes.toString()).toMatch(/^<svg/);

  await page.getByLabel('Content').selectOption('wifi');
  await expect(page.getByText('Enter the network name (SSID) in the options.')).toBeVisible();
  await page.getByLabel('Network name (SSID)').fill('Home');
  await page.getByLabel('Wi-Fi password').fill('pass1234');
  await expect(page.getByRole('img', { name: 'QR code for the Wi-Fi network' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Encoded text' })).toHaveCount(0);
  await expectNoSeriousA11yIssues(page);
});

test('Base64: encode and decode text, encode a file', async ({ page }) => {
  await page.goto('/tools/base64');
  const box = page.getByLabel('Text', { exact: true });
  await box.fill('hello world');
  await expect(page.getByRole('region', { name: 'Base64' }).locator('pre')).toHaveText('aGVsbG8gd29ybGQ=');
  await page.getByLabel('As a data: URL').check({ force: true });
  await expect(page.getByRole('region', { name: 'Base64' }).locator('pre')).toHaveText('data:text/plain;charset=utf-8;base64,aGVsbG8gd29ybGQ=');

  await page.getByLabel('Mode').selectOption('decode');
  await box.fill('aGVsbG8gd29ybGQ');
  await expect(page.getByRole('region', { name: 'Decoded text' }).locator('pre')).toHaveText('hello world');

  await page.getByLabel('Mode').selectOption('encode');
  await page.getByLabel('As a data: URL').uncheck({ force: true });
  await box.fill('');
  await page.locator('input[type=file]').last().setInputFiles({ name: 'tiny.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([0xfb, 0xff]) });
  await expect(page.getByRole('region', { name: /tiny\.bin/ }).locator('pre')).toHaveText('+/8=');
  await expectNoSeriousA11yIssues(page);
});
