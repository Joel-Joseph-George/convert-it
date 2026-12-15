import { test, expect, devices, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from 'fflate';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';

/**
 * Data, text and utility tools (#91, #93). Each test drives the real page and
 * checks what it shows or the file it downloads. Nothing may be uploaded: any
 * request to another host is blocked and POSTs are recorded.
 */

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

// The switch's input is visually hidden, so click the switch itself (its label) and check the result.
async function setToggle(page: Page, name: string, on: boolean): Promise<void> {
  const input = page.getByLabel(name, { exact: true });
  if ((await input.isChecked()) !== on) await page.locator('label', { has: input }).click();
  await expect(input).toBeChecked({ checked: on });
}

async function download(page: Page, click: () => Promise<void>): Promise<{ name: string; bytes: Buffer }> {
  const pending = page.waitForEvent('download');
  await click();
  const file = await pending;
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path()) ?? '') };
}

function recordPosts(page: Page): string[] {
  const posts: string[] = [];
  page.on('request', (r) => r.method() !== 'GET' && posts.push(r.url()));
  return posts;
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

test('XML ⇄ JSON: converts both ways, downloads, and explains bad XML', async ({ page }) => {
  const posts = recordPosts(page);
  await page.goto('/tools/xml-json');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('XML ⇄ JSON');
  const box = page.getByLabel('Text', { exact: true });
  await box.fill('<shelf owner="Ada"><book>Emma</book><book>Persuasion</book></shelf>');
  await expect(page.getByText('Detected XML, converted to JSON.')).toBeVisible();
  const json = { shelf: { '@owner': 'Ada', book: ['Emma', 'Persuasion'] } };
  await expect(region(page, 'JSON').locator('pre')).toHaveText(JSON.stringify(json, null, 2));
  const saved = await download(page, () => page.getByRole('button', { name: 'Download JSON' }).click());
  expect(saved.name).toBe('data.json');
  expect(JSON.parse(saved.bytes.toString())).toEqual(json);

  await page.getByLabel('Attributes').selectOption('ignore');
  await expect(region(page, 'JSON').locator('pre')).not.toContainText('@owner');

  await box.fill('{"note": {"@lang": "en", "#text": "Hi & bye"}}');
  await expect(region(page, 'XML').locator('pre')).toHaveText('<?xml version="1.0" encoding="UTF-8"?>\n<note lang="en">Hi &amp; bye</note>');

  await box.fill('<a>\n  <b>\n</a>');
  await expect(page.getByRole('alert')).toContainText(/Invalid XML at line \d+, column \d+/);
  await box.fill('<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><x>&b;</x>');
  await expect(page.getByRole('alert')).toContainText('declares its own entities');
  await expectNoSeriousA11yIssues(page);
  expect(posts).toEqual([]);
});

test('CSV cleaner: cleans, previews and converts the delimiter', async ({ page }) => {
  await page.goto('/tools/csv-cleaner');
  await page.getByLabel('Text', { exact: true }).fill('Name;Notes;City\n Ada ;; London\n;;\nAda;;London\nGrace;;"New York; NY"\n');
  await page.getByLabel('Remove duplicate rows').check({ force: true });
  await page.getByLabel('Output delimiter').selectOption({ label: 'Tab' });
  await expect(page.getByText('Detected semicolon-separated, saved as tab-separated.')).toBeVisible();
  const preview = region(page, 'Preview');
  await expect(preview.locator('th')).toHaveText(['Name', 'City']);
  await expect(preview.locator('tbody tr')).toHaveCount(2);
  await expect(preview.locator('tbody tr').nth(1).locator('td')).toHaveText(['Grace', 'New York; NY']);
  const saved = await download(page, () => page.getByRole('button', { name: 'Download Cleaned data' }).click());
  expect(saved.name).toBe('data-clean.tsv');
  expect(saved.bytes.toString()).toBe('Name\tCity\nAda\tLondon\nGrace\tNew York; NY');

  await page.getByLabel('Output delimiter').selectOption({ label: 'Pipe (|)' });
  await expect(region(page, 'Cleaned data').locator('pre')).toHaveText('Name|City\nAda|London\nGrace|New York; NY');
  await expectNoSeriousA11yIssues(page);
});

test('Merge or split spreadsheets: merges CSV files and splits a workbook', async ({ page }) => {
  await page.goto('/tools/merge-split-sheets');
  await page.getByLabel('Add a column with the source file').check({ force: true });
  await page.locator('input[type=file]').first().setInputFiles([
    { name: 'north.csv', mimeType: 'text/csv', buffer: Buffer.from('Region,Sales\nNorth,10\n') },
    { name: 'south.csv', mimeType: 'text/csv', buffer: Buffer.from('Sales,Region\n20,South\n') },
  ]);
  await expect(page.getByText('merged.xlsx')).toBeVisible();
  const merged = await download(page, () => page.getByRole('button', { name: 'Download merged.xlsx' }).click());
  const wb = XLSX.read(merged.bytes, { type: 'buffer' });
  expect(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0] ?? ''] as XLSX.WorkSheet, { header: 1 })).toEqual([
    ['Source', 'Region', 'Sales'],
    ['north', 'North', 10],
    ['south', 'South', 20],
  ]);

  await page.getByRole('button', { name: 'Remove north.csv' }).click();
  await page.getByRole('button', { name: 'Remove south.csv' }).click();
  await page.getByLabel('What to do').selectOption('split');
  await page.getByLabel('Save each sheet as').selectOption('csv');
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['q'], [1]]), 'Q1');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['q'], [2]]), 'Q2');
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'year.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(XLSX.write(book, { bookType: 'xlsx', type: 'buffer' }) as Buffer),
  });
  const zip = await download(page, () => page.getByRole('button', { name: 'Download year-sheets.zip' }).click());
  const entries = unzipSync(new Uint8Array(zip.bytes));
  expect(Object.keys(entries)).toEqual(['Q1.csv', 'Q2.csv']);
  expect(strFromU8(entries['Q2.csv'] ?? new Uint8Array())).toBe('q\n2');
  await expectNoSeriousA11yIssues(page);
});

test('JSON diff: lists added, removed and changed paths', async ({ page }) => {
  await page.goto('/tools/json-diff');
  await page.getByLabel('Original JSON', { exact: true }).fill('{"name":"Ada","roles":["admin","dev"],"meta":{"age":36}}');
  await page.getByLabel('Changed JSON', { exact: true }).fill('{"meta":{"age":37,"city":"London"},"name":"Ada","roles":["admin"]}');
  const table = region(page, 'Differences');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await expect(table.locator('tbody tr').nth(0).locator('td')).toHaveText(['Removed', '$.roles[1]', '"dev"', '']);
  await expect(table.locator('tbody tr').nth(1).locator('td')).toHaveText(['Changed', '$.meta.age', '36', '37']);
  await expect(table.locator('tbody tr').nth(2).locator('td')).toHaveText(['Added', '$.meta.city', '', '"London"']);
  const report = await download(page, () => page.getByRole('button', { name: 'Download Report (JSON)' }).click());
  expect(JSON.parse(report.bytes.toString())).toHaveLength(3);

  await page.getByLabel('Changed JSON', { exact: true }).fill('{"roles":["admin","dev"],"meta":{"age":36},"name":"Ada"}');
  await expect(page.getByText(/^No differences/)).toBeVisible();
  await expectNoSeriousA11yIssues(page);
});

test('Find & replace: counts, previews and replaces; a catastrophic regex is stopped', async ({ page }) => {
  await page.goto('/tools/find-replace');
  const text = page.getByLabel('Text', { exact: true });
  await text.fill('The cat sat. Concatenate the Cat.');
  await page.getByLabel('Find', { exact: true }).fill('cat');
  await page.getByLabel('Replace with', { exact: true }).fill('dog');
  await expect(page.getByText('Matches').locator('..')).toContainText('3');
  await setToggle(page, 'Whole words only', true);
  await expect(page.getByText('Matches').locator('..')).toContainText('2');
  const preview = region(page, 'Preview');
  await expect(preview.locator('del')).toHaveText([/cat/, /Cat/]);
  await expect(preview.locator('ins')).toHaveText([/dog/, /dog/]);
  const saved = await download(page, () => page.getByRole('button', { name: 'Download Result' }).click());
  expect(saved.bytes.toString()).toBe('The dog sat. Concatenate the dog.');

  await setToggle(page, 'Whole words only', false);
  await setToggle(page, 'Regular expression', true);
  await text.fill('2024-05-01');
  await page.getByLabel('Find', { exact: true }).fill('(\\d+)-(\\d+)-(\\d+)');
  await page.getByLabel('Replace with', { exact: true }).fill('$3/$2/$1');
  await expect(region(page, 'Result').locator('pre')).toHaveText('01/05/2024');

  // (a+)+$ against many a's and a non-matching end backtracks for minutes on the main thread.
  await text.fill(`${'a'.repeat(40)}!`);
  await page.getByLabel('Find', { exact: true }).fill('(a+)+$');
  await expect(page.getByRole('alert')).toContainText('took longer than 2 seconds', { timeout: 8000 });
  // The page still responds, and the next search works.
  await page.getByLabel('Find', { exact: true }).fill('a!');
  await expect(page.getByText('Matches').locator('..')).toContainText('1');
  await expectNoSeriousA11yIssues(page);
});

test('Markdown editor: live preview and .md, HTML and PDF downloads', async ({ page }) => {
  const posts = recordPosts(page);
  await page.goto('/tools/markdown-editor');
  const editor = page.getByLabel('Markdown', { exact: true });
  await expect(region(page, 'Preview').getByRole('heading', { level: 1 })).toHaveText('Welcome to the Markdown editor');
  await editor.fill('# Trip notes\n\n- **Pack** bags\n- [Map](https://example.com)\n\n<script>window.hacked = 1</script>\n<img src="https://example.com/x.png" alt="photo">');
  const preview = region(page, 'Preview');
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Trip notes');
  await expect(preview.locator('strong')).toHaveText('Pack');
  await expect(preview.getByRole('link', { name: 'Map' })).toHaveAttribute('target', '_blank');
  await expect(preview.locator('script, img')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();

  const md = await download(page, () => page.getByRole('button', { name: 'Save .md' }).click());
  expect(md.name).toBe('Trip notes.md');
  expect(md.bytes.toString()).toContain('- **Pack** bags');
  const html = await download(page, () => page.getByRole('button', { name: 'Save HTML' }).click());
  expect(html.name).toBe('Trip notes.html');
  const htmlText = html.bytes.toString();
  expect(htmlText).toContain('<title>Trip notes</title>');
  expect(htmlText).toContain("default-src 'none'");
  expect(htmlText).toContain('<strong>Pack</strong>');
  expect(htmlText).not.toContain('<script');
  const pdf = await download(page, () => page.getByRole('button', { name: 'Save PDF' }).click());
  expect(pdf.name).toBe('Trip notes.pdf');
  expect(pdf.bytes.subarray(0, 5).toString()).toBe('%PDF-');

  // The draft survives a reload.
  await page.reload();
  await expect(page.getByLabel('Markdown', { exact: true })).toHaveValue(/# Trip notes/);
  await expectNoSeriousA11yIssues(page);
  expect(posts).toEqual([]);
});

test('Encrypt & decrypt: round trip, wrong password, and the lost-password warning', async ({ page }) => {
  const posts = recordPosts(page);
  await page.goto('/tools/encrypt-file');
  await expect(page.getByRole('note')).toContainText('A lost password can’t be recovered');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('meet at noon') });
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByLabel('Type the password again').fill('correct horse battery staple');
  await expect(page.getByText('The passwords don’t match.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Encrypt file' })).toBeDisabled();
  await page.getByLabel('Type the password again').fill('correct horse battery');
  await page.getByRole('button', { name: 'Encrypt file' }).click();
  const sealed = await download(page, () => page.getByRole('button', { name: 'Download plan.txt.cvte' }).click());
  expect(sealed.bytes.subarray(0, 4).toString()).toBe('CVTE');
  expect(sealed.bytes.includes(Buffer.from('meet at noon'))).toBe(false);
  expect(sealed.bytes.includes(Buffer.from('plan.txt'))).toBe(false);

  await page.getByRole('button', { name: 'Choose another file' }).click();
  await page.locator('input[type=file]').first().setInputFiles({ name: 'plan.txt.cvte', mimeType: 'application/octet-stream', buffer: sealed.bytes });
  // An encrypted file switches the page to Decrypt.
  await expect(page.getByRole('radio', { name: 'Decrypt' })).toBeChecked();
  await page.getByLabel('Password', { exact: true }).fill('wrong password');
  await page.getByRole('button', { name: 'Decrypt file', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Wrong password, or the file was changed or damaged.');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Decrypt file', exact: true }).click();
  const opened = await download(page, () => page.getByRole('button', { name: 'Download plan.txt' }).click());
  expect(opened.name).toBe('plan.txt');
  expect(opened.bytes.toString()).toBe('meet at noon');
  await expectNoSeriousA11yIssues(page);
  expect(posts).toEqual([]);
});

const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);

test('File type detector: spots a file whose extension lies', async ({ page }) => {
  await page.goto('/tools/file-type');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'invoice.pdf', mimeType: 'application/pdf', buffer: PNG_HEAD });
  await expect(page.getByRole('alert')).toContainText('invoice.pdf is really a PNG image, but has .pdf.');
  await expect(page.getByText('image/png')).toBeVisible();
  await page.locator('input[type=file]').first().setInputFiles([
    { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n') },
    { name: 'b.png', mimeType: 'image/png', buffer: PNG_HEAD },
  ]);
  const table = region(page, 'File types');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  const csv = await download(page, () => page.getByRole('button', { name: 'Download File types' }).click());
  expect(csv.bytes.toString()).toContain('a.pdf,PDF document,application/pdf,Matches');
  await expectNoSeriousA11yIssues(page);
});

test('Home page drop warns when an extension does not match the contents', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'photo.pdf', mimeType: 'application/pdf', buffer: PNG_HEAD });
  await expect(page.getByRole('note')).toContainText('photo.pdf looks like a PNG image, not a .pdf file.');
  await expect(page.getByRole('link', { name: 'Check with the File Type Detector' })).toHaveAttribute('href', '/tools/file-type');
});

test('QR scanner: reads a picture, shows the link and never opens it', async ({ page, context }) => {
  await page.goto('/tools/qr-scanner');
  const png = await QRCode.toBuffer('https://example.com/menu?table=7', { width: 300 });
  await page.locator('input[type=file]').first().setInputFiles({ name: 'menu.png', mimeType: 'image/png', buffer: png });
  const card = region(page, 'Scanned link');
  await expect(card.locator('pre')).toHaveText('https://example.com/menu?table=7');
  await expect(card).toContainText('This code points to example.com');
  await expect(card.getByRole('link', { name: /Open link/ })).toHaveAttribute('rel', 'noopener noreferrer');
  expect(context.pages()).toHaveLength(1);

  const wifi = await QRCode.toBuffer('WIFI:T:WPA;S:Cafe;P:latte123;;');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'wifi.png', mimeType: 'image/png', buffer: wifi });
  await expect(region(page, 'Scanned wi-fi network')).toContainText('latte123');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'blank.png', mimeType: 'image/png', buffer: PNG_BLANK });
  await expect(page.getByRole('alert')).toContainText('No QR code found');
  await expectNoSeriousA11yIssues(page);
});

/** A 1×1 white PNG. */
const PNG_BLANK = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC', 'base64');

for (const engine of ['native', 'jsQR'] as const) {
  test(`QR scanner: reads a code from the camera (${engine})`, async ({ page }) => {
    const dataUrl = `data:image/png;base64,${(await QRCode.toBuffer('Hello from the camera', { width: 320, margin: 4 })).toString('base64')}`;
    // A fake camera: a canvas stream showing a QR code. With 'jsQR', the browser's BarcodeDetector is hidden.
    await page.addInitScript(
      ({ url, hideNative }) => {
        if (hideNative) delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
        const fake = async (): Promise<MediaStream> => {
          const canvas = document.createElement('canvas');
          canvas.width = 480;
          canvas.height = 360;
          const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
          const img = new Image();
          img.src = url;
          await img.decode();
          const draw = (): void => {
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 80, 20);
            requestAnimationFrame(draw);
          };
          draw();
          return canvas.captureStream(15);
        };
        Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: fake }, configurable: true });
      },
      { url: dataUrl, hideNative: engine === 'jsQR' },
    );
    await page.goto('/tools/qr-scanner');
    await page.getByRole('button', { name: 'Scan with camera' }).click();
    await expect(region(page, 'Scanned text').locator('pre')).toHaveText('Hello from the camera', { timeout: 10000 });
    await expect(page.getByText('The camera has stopped.')).toBeVisible();
    await expect(page.getByLabel('Camera view')).toHaveCount(0);
  });
}

test('QR scanner: explains a blocked camera', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
      configurable: true,
    });
  });
  await page.goto('/tools/qr-scanner');
  await page.getByRole('button', { name: 'Scan with camera' }).click();
  await expect(page.getByRole('alert')).toContainText('Camera access was blocked');
});

test('Password generator: length, character sets, passphrases and strength', async ({ page }) => {
  await page.goto('/tools/password-generator');
  const first = page.locator('output[aria-label="Password 1"]');
  await expect(first).toHaveText(/^.{20}$/);
  await page.getByLabel('Length').fill('32');
  await expect(first).toHaveText(/^.{32}$/);
  await page.getByLabel('Symbols (!@#…)').uncheck();
  await page.getByLabel('Uppercase (A–Z)').uncheck();
  await expect(first).toHaveText(/^[a-z0-9]{32}$/);
  await expect(page.getByText(/Very strong · about 165 bits/)).toBeVisible();
  const before = await first.textContent();
  await page.getByRole('button', { name: 'Generate again' }).click();
  await expect(first).not.toHaveText(before ?? '');

  await page.getByRole('radio', { name: 'Passphrase' }).check({ force: true });
  const phrase = page.locator('output[aria-label="Passphrase 1"]');
  await expect(phrase).toHaveText(/^[a-z]+(-[a-z]+){5}$/);
  await expect(page.getByText(/Strong · about 66 bits/)).toBeVisible();
  await page.getByLabel('How many').selectOption('5');
  await expect(page.locator('output[aria-label^="Passphrase"]')).toHaveCount(5);
  await expectNoSeriousA11yIssues(page);
});

test('URL encode & decode: decodes, encodes and lists query parameters', async ({ page }) => {
  await page.goto('/tools/url-encode');
  const box = page.getByLabel('Text', { exact: true });
  await box.fill('https://shop.example/search?q=red+shoes&size=42%20EU&utm_source=mail');
  await expect(region(page, 'Decoded').locator('pre')).toHaveText('https://shop.example/search?q=red shoes&size=42 EU&utm_source=mail');
  const params = region(page, 'Query parameters (3)');
  await expect(params.locator('tbody tr').nth(0).locator('td')).toHaveText(['q', 'red shoes']);
  await expect(params.locator('tbody tr').nth(1).locator('td')).toHaveText(['size', '42 EU']);
  const csv = await download(page, () => page.getByRole('button', { name: 'Download Query parameters (3)' }).click());
  expect(csv.bytes.toString()).toBe('Name,Value\nq,red shoes\nsize,42 EU\nutm_source,mail');
  await page.getByLabel('Mode').selectOption('encode');
  await box.fill('a b&c/d');
  await expect(region(page, 'Encoded').locator('pre')).toHaveText('a%20b%26c%2Fd');
  await expectNoSeriousA11yIssues(page);
});

const b64url = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');

test('JWT decoder: header, payload and expiry, with the not-verified warning', async ({ page }) => {
  await page.goto('/tools/jwt-decoder');
  const exp = Math.floor(Date.now() / 1000) - 3600;
  const token = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({ sub: 'user-1', name: 'Zoë', exp })}.sig`;
  await page.getByLabel('Text', { exact: true }).fill(`Bearer ${token}`);
  await expect(page.getByText(/signature is NOT verified/)).toBeVisible();
  await expect(page.getByRole('alert')).toContainText(/^Expired/);
  await expect(region(page, 'Header').locator('pre')).toContainText('"alg": "RS256"');
  await expect(region(page, 'Payload').locator('pre')).toContainText('"name": "Zoë"');
  const payload = await download(page, () => page.getByRole('button', { name: 'Download Payload' }).click());
  expect(JSON.parse(payload.bytes.toString())).toEqual({ sub: 'user-1', name: 'Zoë', exp });
  await expectNoSeriousA11yIssues(page);
});

test.describe('Timestamp converter', () => {
  // The table starts with the device's own zone, so pin it: CI runners are UTC, laptops often aren't.
  test.describe('in Asia/Kolkata', () => {
    test.use({ timezoneId: 'Asia/Kolkata' });

    test('seconds, milliseconds and time zones', async ({ page }) => {
      await page.goto('/tools/timestamp-converter');
      await expect(page.getByText(/Read as: Now/)).toBeVisible();
      const box = page.getByLabel('Text', { exact: true });
      await box.fill('1700000000');
      await expect(page.getByText('2023-11-14T22:13:20.000Z')).toBeVisible();
      await page.getByLabel('Also show time zone (e.g. America/Chicago)').fill('America/Chicago');
      const table = region(page, 'In other time zones');
      await expect(table.locator('tr', { hasText: 'Asia/Kolkata (yours)' }).locator('td').nth(1)).toHaveText('2023-11-15 03:43:20 GMT+5:30');
      await expect(table.locator('tr', { hasText: 'America/Chicago' }).locator('td').nth(1)).toHaveText('2023-11-14 16:13:20 GMT-6');
      await expect(table.locator('tr', { hasText: 'Asia/Tokyo' }).locator('td').nth(1)).toHaveText('2023-11-15 07:13:20 GMT+9');
      await box.fill('1700000000123');
      await expect(page.getByText('Read as: Unix milliseconds (by its size).')).toBeVisible();
      const csv = await download(page, () => page.getByRole('button', { name: 'Download In other time zones' }).click());
      expect(csv.bytes.toString()).toContain('Asia/Kolkata (yours),2023-11-15 03:43:20 GMT+5:30');
      expect(csv.bytes.toString()).toContain('UTC,2023-11-14 22:13:20 GMT+0');
      await expectNoSeriousA11yIssues(page);
    });
  });

  // A device set to UTC gets one "UTC (yours)" row, not a second plain UTC row.
  test.describe('in UTC', () => {
    test.use({ timezoneId: 'UTC' });

    test('the UTC row is marked as yours and not repeated', async ({ page }) => {
      await page.goto('/tools/timestamp-converter');
      await page.getByLabel('Text', { exact: true }).fill('1700000000');
      const table = region(page, 'In other time zones');
      await expect(table.locator('tr', { hasText: 'UTC (yours)' }).locator('td').nth(1)).toHaveText('2023-11-14 22:13:20 GMT+0');
      await expect(table.locator('td', { hasText: /^UTC/ })).toHaveCount(1);
      const csv = await download(page, () => page.getByRole('button', { name: 'Download In other time zones' }).click());
      expect(csv.bytes.toString()).toContain('UTC (yours),2023-11-14 22:13:20 GMT+0');
      expect(csv.bytes.toString()).not.toMatch(/^UTC,/m);
    });
  });
});

// ---- Phones: every tool on a Pixel 7 (touch only, narrow screen) ----

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType: _browser, ...PIXEL_7 } = devices['Pixel 7'];

async function expectFitsScreen(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'page is wider than the screen').toBeLessThanOrEqual(0);
  // Touch-only devices get no drag-and-drop or keyboard-shortcut wording.
  await expect(page.getByText(/drag and drop|right-click|Ctrl\+|⌘/i)).toHaveCount(0);
}

test.describe('on a phone (Pixel 7)', () => {
  test.use(PIXEL_7);

  const textTools: { id: string; input: string; expect: RegExp; options?: (page: Page) => Promise<void> }[] = [
    { id: 'xml-json', input: '<a><b>1</b></a>', expect: /"b": "1"/ },
    { id: 'csv-cleaner', input: 'a;b\n 1 ;2\n', expect: /a;b\n1;2/ },
    { id: 'url-encode', input: 'a%20b', expect: /a b/ },
    { id: 'jwt-decoder', input: `${b64url({ alg: 'HS256' })}.${b64url({ sub: 'x' })}.s`, expect: /"sub": "x"/ },
    
    {
      id: 'find-replace',
      input: 'one two one',
      expect: /^1 two 1$/,
      options: async (page) => {
        await page.getByLabel('Find', { exact: true }).fill('one');
        await page.getByLabel('Replace with', { exact: true }).fill('1');
      },
    },
  ];

  for (const t of textTools) {
    test(`${t.id} works on a phone`, async ({ page }) => {
      await page.goto(`/tools/${t.id}`);
      await page.getByLabel('Text', { exact: true }).fill(t.input);
      await t.options?.(page);
      await expect(page.getByRole('complementary', { name: 'Results' }).locator('pre').filter({ hasText: t.expect }).first()).toBeVisible();
      await expectFitsScreen(page);
    });
  }

  test('timestamp-converter works on a phone', async ({ page }) => {
    await page.goto('/tools/timestamp-converter');
    await page.getByLabel('Text', { exact: true }).fill('0');
    await expect(page.getByText('1970-01-01T00:00:00.000Z')).toBeVisible();
    await expect(page.getByText('Your local time', { exact: true })).toBeVisible();
    await expectFitsScreen(page);
  });

  test('json-diff works on a phone', async ({ page }) => {
    await page.goto('/tools/json-diff');
    await page.getByLabel('Original JSON', { exact: true }).fill('{"a":1}');
    await page.getByLabel('Changed JSON', { exact: true }).fill('{"a":2}');
    await expect(region(page, 'Differences').locator('td').nth(1)).toHaveText('$.a');
    await expectFitsScreen(page);
  });

  test('file tools work on a phone', async ({ page }) => {
    await page.goto('/tools/file-type');
    await page.locator('input[type=file]').first().setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: PNG_HEAD });
    await expect(page.getByRole('alert')).toContainText('really a PNG image');
    await expectFitsScreen(page);

    await page.goto('/tools/merge-split-sheets');
    await page.locator('input[type=file]').first().setInputFiles([
      { name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from('x\n1') },
      { name: 'b.csv', mimeType: 'text/csv', buffer: Buffer.from('x\n2') },
    ]);
    const merged = await download(page, () => page.getByRole('button', { name: 'Download merged.xlsx' }).click());
    expect(merged.bytes.subarray(0, 2).toString()).toBe('PK');
    await expectFitsScreen(page);
  });

  test('encrypt-file works on a phone', async ({ page }) => {
    await page.goto('/tools/encrypt-file');
    await page.locator('input[type=file]').first().setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
    await page.getByLabel('Password', { exact: true }).fill('pw for phone');
    await page.getByLabel('Type the password again').fill('pw for phone');
    await page.getByRole('button', { name: 'Encrypt file' }).tap();
    const sealed = await download(page, () => page.getByRole('button', { name: 'Download a.txt.cvte' }).tap());
    expect(sealed.bytes.subarray(0, 4).toString()).toBe('CVTE');
    await expectFitsScreen(page);
  });

  test('markdown-editor works on a phone: write and preview take turns', async ({ page }) => {
    await page.goto('/tools/markdown-editor');
    await page.getByLabel('Markdown', { exact: true }).fill('# Phone note');
    await expect(region(page, 'Preview')).toBeHidden();
    await page.getByRole('button', { name: 'Preview', exact: true }).tap();
    await expect(region(page, 'Preview').getByRole('heading', { level: 1 })).toHaveText('Phone note');
    await expect(page.getByLabel('Markdown', { exact: true })).toBeHidden();
    const md = await download(page, () => page.getByRole('button', { name: 'Save .md' }).tap());
    expect(md.bytes.toString()).toBe('# Phone note');
    await expectFitsScreen(page);
  });

  test('qr-scanner and password-generator work on a phone', async ({ page }) => {
    await page.goto('/tools/qr-scanner');
    const png = await QRCode.toBuffer('https://example.com/phone', { width: 240 });
    await page.locator('input[type=file]').first().setInputFiles({ name: 'q.png', mimeType: 'image/png', buffer: png });
    await expect(region(page, 'Scanned link').locator('pre')).toHaveText('https://example.com/phone');
    await expectFitsScreen(page);

    await page.goto('/tools/password-generator');
    await expect(page.locator('output[aria-label="Password 1"]')).toHaveText(/^.{20}$/);
    await page.getByRole('button', { name: 'Generate again' }).tap();
    await expectFitsScreen(page);
  });
});
