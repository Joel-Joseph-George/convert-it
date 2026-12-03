import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/** Instant tools: results update as you type, files open into the text box, nothing is uploaded. */

test.beforeEach(async ({ context }) => {
  // Instant tools never talk to a server: fail the test if anything leaves this machine.
  await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, (route) => route.abort());
});

test('Word counter: counts as you type and opens a dropped text file', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', (r) => r.method() !== 'GET' && posts.push(r.url()));
  await page.goto('/tools/word-counter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Word & Character Counter');

  const box = page.getByLabel('Text', { exact: true });
  await box.fill('One two three. Four five!\n\nSix.');
  const stat = (label: string) => page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd');
  await expect(stat('Words')).toHaveText('6');
  await expect(stat('Sentences')).toHaveText('3');
  await expect(stat('Paragraphs')).toHaveText('2');

  await page.getByLabel('Open a file').setInputFiles({ name: 'essay.txt', mimeType: 'text/plain', buffer: Buffer.from('alpha beta gamma delta') });
  await expect(page.getByText('from essay.txt')).toBeVisible();
  await expect(stat('Words')).toHaveText('4');

  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(stat('Words')).toHaveText('0');
  expect(posts).toEqual([]);
});

test('Case converter: every case, copy and download', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/tools/case-converter');
  await expect(page.getByText('Results appear here as you type.')).toBeVisible();

  await page.getByLabel('Text', { exact: true }).fill('user first name');
  const snake = page.getByRole('region', { name: 'snake_case' });
  await expect(snake.locator('pre')).toHaveText('user_first_name');
  await expect(page.getByRole('region', { name: 'Title Case' }).locator('pre')).toHaveText('User First Name');

  await snake.getByRole('button', { name: 'Copy snake_case' }).click();
  await expect(snake.getByText('Copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('user_first_name');

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download camelCase' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('text-camel.txt');
  const path = await download.path();
  expect(path).toBeTruthy();
  expect((await readFile(path ?? '')).toString()).toBe('userFirstName');
});

test('Home: a dropped text file opens in the word counter', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('one two three') });
  await page.getByRole('button', { name: /Count words/ }).first().click();
  await expect(page).toHaveURL(/\/tools\/word-counter$/);
  await expect(page.getByLabel('Text', { exact: true })).toHaveValue('one two three');
});
