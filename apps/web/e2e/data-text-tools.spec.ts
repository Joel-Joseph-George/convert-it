import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import * as XLSX from 'xlsx';

/** Data and text tools (#67): everything runs in the page, nothing is uploaded. */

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

test('JSON formatter: formats, minifies, shows a tree and points at errors', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', (r) => r.method() !== 'GET' && posts.push(r.url()));
  await page.goto('/tools/json-formatter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('JSON Formatter');

  await page.getByLabel('Text', { exact: true }).fill('{"name":"Ada","langs":["en","fr"]}');
  await expect(page.getByText('Valid JSON.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Formatted' }).locator('pre')).toHaveText('{\n  "name": "Ada",\n  "langs": [\n    "en",\n    "fr"\n  ]\n}');
  const tree = page.getByRole('region', { name: 'Tree' });
  await expect(tree.getByText('"Ada"')).toBeVisible();
  await tree.getByRole('button', { name: /langs/ }).click();
  await expect(tree.getByText('"fr"')).toBeHidden();

  await page.getByLabel('Indent').selectOption('4');
  await expect(page.getByRole('region', { name: 'Formatted' }).locator('pre')).toContainText('    "name"');
  await page.getByLabel('Output').selectOption('minify');
  await expect(page.getByRole('region', { name: 'Minified' }).locator('pre')).toHaveText('{"name":"Ada","langs":["en","fr"]}');

  await page.getByLabel('Text', { exact: true }).fill('{\n  "a": 1,\n  "b": tru\n}');
  await expect(page.getByRole('alert')).toContainText('line 3, column 8');
  await expectNoSeriousA11yIssues(page);
  expect(posts).toEqual([]);
});

test('YAML ⇄ JSON: detects the direction and can be forced', async ({ page }) => {
  await page.goto('/tools/yaml-json');
  const box = page.getByLabel('Text', { exact: true });
  await box.fill('name: Ada\ntags:\n  - math\n');
  await expect(page.getByText('Detected YAML, converted to JSON.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'JSON' }).locator('pre')).toHaveText('{\n  "name": "Ada",\n  "tags": [\n    "math"\n  ]\n}');

  await box.fill('{"a": [1, 2]}');
  await expect(page.getByRole('region', { name: 'YAML' }).locator('pre')).toHaveText('a:\n  - 1\n  - 2');

  await page.getByLabel('Direction').selectOption('yaml-to-json');
  await expect(page.getByRole('region', { name: 'JSON' }).locator('pre')).toContainText('"a": [');

  await page.getByLabel('Direction').selectOption('auto');
  await box.fill('a: [1, 2\nb: 3');
  await expect(page.getByRole('alert')).toContainText('Invalid YAML');
  await expectNoSeriousA11yIssues(page);
});

test('Text diff: lines, words and ignore options', async ({ page }) => {
  await page.goto('/tools/text-diff');
  await page.getByLabel('Before', { exact: true }).fill('one\ntwo\nthree');
  await page.getByLabel('After', { exact: true }).fill('one\nTWO\nthree\nfour');
  const diff = page.getByRole('region', { name: 'Differences' });
  await expect(diff.locator('del')).toContainText('two');
  await expect(diff.locator('ins')).toContainText(['TWO', 'four']);

  await page.getByLabel('Ignore case').check({ force: true });
  await expect(diff.locator('del')).toHaveCount(0);
  await expect(diff.locator('ins')).toHaveText(/four/);

  await page.getByLabel('Compare by').selectOption('words');
  await page.getByLabel('Before', { exact: true }).fill('the quick fox');
  await page.getByLabel('After', { exact: true }).fill('the slow fox');
  await expect(diff.locator('del')).toHaveText(/quick/);
  await expect(diff.locator('ins')).toHaveText(/slow/);

  await page.getByLabel('After', { exact: true }).fill('the quick fox');
  await expect(page.getByText('No differences: the texts match.')).toBeVisible();
  await expectNoSeriousA11yIssues(page);
});

test('Text cleaner: trims, dedupes, sorts and counts lines', async ({ page }) => {
  await page.goto('/tools/text-cleaner');
  await page.getByLabel('Text', { exact: true }).fill('  pear \n\napple\npear\n\n banana');
  const result = page.getByRole('region', { name: 'Cleaned text' }).locator('pre');
  await expect(result).toHaveText('pear\napple\npear\nbanana');
  await page.getByLabel('Remove duplicate lines').check({ force: true });
  await page.getByLabel('Sort lines').selectOption('asc');
  await expect(result).toHaveText('apple\nbanana\npear');
  const stat = (label: string) => page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd');
  await expect(stat('Lines before')).toHaveText('6');
  await expect(stat('Lines after')).toHaveText('3');

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Cleaned text' }).click();
  expect((await pending).suggestedFilename()).toBe('text-clean.txt');
  await expectNoSeriousA11yIssues(page);
});

test('CSV & Excel viewer: sorts, filters, pages and shows column stats', async ({ page }) => {
  await page.goto('/tools/data-viewer');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('CSV & Excel Viewer');

  const lines = ['name,score,city'];
  for (let i = 1; i <= 450; i++) lines.push(`person ${i},${i % 50},${i % 2 ? 'Oslo' : 'Lima'}`);
  await page.locator('input[type=file]').setInputFiles({ name: 'people.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) });

  await expect(page.getByText('people.csv')).toBeVisible();
  const status = page.getByRole('status').filter({ hasText: 'Showing' });
  await expect(status).toHaveText('Showing 200 of 450 rows.');
  const table = page.getByRole('table', { name: /people\.csv/ });
  await expect(table.locator('tbody tr')).toHaveCount(200);
  await page.getByRole('button', { name: 'Show 200 more rows' }).click();
  await expect(table.locator('tbody tr')).toHaveCount(400);

  // Sort by score, descending on the second click.
  await page.getByRole('button', { name: 'score' }).click();
  await expect(page.getByRole('columnheader', { name: 'score' })).toHaveAttribute('aria-sort', 'ascending');
  await expect(table.locator('tbody tr').first().locator('td').nth(1)).toHaveText('0');
  await page.getByRole('button', { name: 'score' }).click();
  await expect(table.locator('tbody tr').first().locator('td').nth(1)).toHaveText('49');

  await page.getByLabel('Filter rows').fill('person 12');
  await expect(status).toContainText('Showing 11 of 11 rows (filtered from 450)');

  const scoreRow = page.locator('section[aria-labelledby="viewer-stats"] tbody tr').filter({ has: page.getByRole('rowheader', { name: 'score' }) });
  await page.getByLabel('Filter rows').fill('');
  await expect(scoreRow.locator('td')).toHaveText(['450', '0', '50', '0', '49', '24.5']);
  await expectNoSeriousA11yIssues(page);
});

test('CSV & Excel viewer: opens each sheet of an Excel file', async ({ page }) => {
  await page.goto('/tools/data-viewer');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['item', 'qty'], ['bolt', 4], ['nut', 10]]), 'Stock');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['who'], ['Ada']]), 'People');
  const buffer = Buffer.from(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer);
  await page.locator('input[type=file]').setInputFiles({ name: 'stock.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });

  const table = page.getByRole('table', { name: /stock\.xlsx/ });
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table.locator('tbody tr').nth(1).locator('td')).toHaveText(['nut', '10']);
  await page.getByLabel('Sheet', { exact: true }).selectOption('People');
  await expect(table.locator('tbody td')).toHaveText(['Ada']);
});
