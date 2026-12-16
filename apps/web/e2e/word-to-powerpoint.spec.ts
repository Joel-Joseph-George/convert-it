import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import AxeBuilder from '@axe-core/playwright';

/**
 * Word to PowerPoint runs in the browser: the page reads the .docx, picks the
 * key points, lets the user edit them and builds the .pptx, all with every
 * request off this machine blocked.
 */

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);

async function blockServer(page: Page): Promise<string[]> {
  const uploads: string[] = [];
  const record = (route: import('@playwright/test').Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'GET' || !/\/api\/(health|limits)$/.test(path)) uploads.push(`${request.method()} ${request.url()}`);
    return route.abort();
  };
  await page.context().route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, record);
  await page.route('**/api/**', record);
  return uploads;
}

async function open(page: Page, name: string) {
  await page.goto('/tools/word-to-powerpoint');
  await page.locator('input[type=file]').setInputFiles({
    name,
    buffer: await readFile(fixture(name)),
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  await expect(page.getByRole('navigation', { name: 'Slides' })).toBeVisible({ timeout: 30_000 });
}

const slideList = (page: Page) => page.getByRole('navigation', { name: 'Slides' }).getByRole('listitem');

/** Text runs of each slide in the .pptx, in order. */
async function slidesText(bytes: Buffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files)
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => Number(a.replace(/\D/g, '')) - Number(b.replace(/\D/g, '')));
  return Promise.all(
    names.map(async (n) => {
      const xml = (await zip.file(n)?.async('string')) ?? '';
      return (xml.match(/<a:t>[^<]*<\/a:t>/g) ?? []).map((t) => t.slice(5, -6)).join(' | ');
    }),
  );
}

test('turns a Word file into an edited .pptx without uploading it', async ({ page }) => {
  const uploads = await blockServer(page);
  await open(page, 'policy.docx');

  await expect(slideList(page)).toHaveText([/Title slide/, /Agenda/, /Purpose/, /Eligibility/, /Working hours/, /Equipment/, /Security/, /Communication/, /Review of this policy/]);

  // Edit the Security slide: rename it, and swap in a suggested sentence.
  await slideList(page).filter({ hasText: 'Security' }).getByRole('button').click();
  await page.getByLabel('Title', { exact: true }).fill('Keeping data safe');
  await page.getByRole('button', { name: /Add as a bullet: Lost or stolen devices/ }).click();
  await expect(page.getByRole('img', { name: 'Slide preview: Keeping data safe' })).toContainText('Lost or stolen devices');

  // Delete a slide, then undo it.
  await slideList(page).filter({ hasText: 'Eligibility' }).getByRole('button').click();
  await page.getByRole('button', { name: 'Delete slide' }).click();
  await expect(slideList(page).filter({ hasText: 'Eligibility' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(slideList(page).filter({ hasText: 'Eligibility' })).toHaveCount(1);

  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .pptx' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('policy.pptx');
  const bytes = await readFile(await download.path());

  const slides = await slidesText(bytes);
  expect(slides).toHaveLength(9);
  expect(slides[0]).toBe('Remote Work Policy | How we work from home, starting January 2027');
  expect(slides[1]).toContain('Agenda');
  expect(slides[1]).toContain('Equipment and security');
  const security = slides.find((s) => s.startsWith('Keeping data safe'));
  expect(security).toContain('Lost or stolen devices must be reported to IT within 24 hours');
  expect(slides.find((s) => s.startsWith('Equipment'))).toContain('Provided by');

  const zip = await JSZip.loadAsync(bytes);
  expect(Object.keys(zip.files).some((f) => /^ppt\/media\/.+\.png$/.test(f))).toBe(true);
  expect(Object.keys(zip.files).filter((f) => /notesSlide\d+\.xml$/.test(f)).length).toBeGreaterThan(0);
  expect(await zip.file('ppt/slides/slide3.xml')?.async('string')).toContain('111827');

  expect(uploads).toEqual([]);
});

test('titles slides from the text when the document has no headings', async ({ page }) => {
  await blockServer(page);
  await open(page, 'essay.docx');
  await expect(slideList(page).filter({ hasText: 'Not every tree suits every street' })).toHaveCount(1);
  await expect(slideList(page).filter({ hasText: 'Agenda' })).toHaveCount(1);
});

test('says so when the file is not a Word document', async ({ page }) => {
  await page.goto('/tools/word-to-powerpoint');
  await page.locator('input[type=file]').setInputFiles({ name: 'broken.docx', buffer: Buffer.from('not a zip'), mimeType: 'application/octet-stream' });
  await expect(page.getByText('This file could not be read. Is it a Word .docx document?')).toBeVisible({ timeout: 30_000 });
});

for (const theme of ['light', 'dark'] as const) {
  test(`the slide editor has no serious accessibility issues (${theme})`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('convertit_theme', t), theme);
    await open(page, 'policy.docx');
    await slideList(page).filter({ hasText: 'Equipment' }).getByRole('button').click();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const serious = results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 5).map((n) => n.target.join(' ')).join('\n  ')}`);
    expect(serious, serious.join('\n')).toEqual([]);
  });
}
