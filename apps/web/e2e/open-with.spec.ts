import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * "Open with → ConvertIt" (#122). Real launches need an installed app, so the
 * test stands in for the browser: it gives the page a Launch Queue and feeds it
 * files the way Chrome does after a file is opened with ConvertIt.
 */
async function fakeLaunchQueue(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Consumer = (params: { files: { kind: string; getFile: () => Promise<File> }[] }) => void;
    const w = window as unknown as { __launch: (files: { name: string; type: string; text: string }[]) => void };
    let consumer: Consumer | null = null;
    // Chromium has its own (read-only) launchQueue; shadow it with ours.
    Object.defineProperty(window, 'launchQueue', { configurable: true, value: { setConsumer: (c: Consumer) => (consumer = c) } });
    w.__launch = (files) =>
      consumer?.({ files: files.map((f) => ({ kind: 'file', getFile: async () => new File([f.text], f.name, { type: f.type }) })) });
  });
}

async function launch(page: Page, files: { name: string; type: string; text: string }[]): Promise<void> {
  await page.evaluate((f) => (window as unknown as { __launch: (x: typeof f) => void }).__launch(f), files);
}

async function expectNoSeriousA11yIssues(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`);
  expect(serious, serious.join('\n')).toEqual([]);
}

test('a CSV opened with ConvertIt lands in a tool with the file added', async ({ page }) => {
  await fakeLaunchQueue(page);
  await page.goto('/share?opened=1');
  await launch(page, [{ name: 'team.csv', type: 'text/csv', text: 'name,role\nAda,Engineer' }]);
  await expect(page).toHaveURL(/\/tools\/csv-to-[a-z]+$/);
  await expect(page.getByText('team.csv').first()).toBeVisible();
});

test('a file opened while ConvertIt is already open on another page is still picked up', async ({ page }) => {
  await fakeLaunchQueue(page);
  await page.goto('/tools');
  await expect(page.locator('h1')).toBeVisible();
  await launch(page, [{ name: 'notes.txt', type: 'text/plain', text: 'Hello' }]);
  await expect(page).toHaveURL(/\/tools\/text-to-pdf$/);
  await expect(page.getByText('notes.txt').first()).toBeVisible();
});

test('the manifest lets installed ConvertIt open PDFs, photos and Office files', async ({ request }) => {
  const manifest = (await (await request.get('/manifest.webmanifest')).json()) as {
    file_handlers: { action: string; accept: Record<string, string[]> }[];
  };
  const extensions = manifest.file_handlers.flatMap((h) => Object.values(h.accept).flat());
  for (const ext of ['.pdf', '.jpg', '.heic', '.docx', '.xlsx', '.pptx', '.csv', '.mp3', '.mp4']) expect(extensions).toContain(ext);
});

test('the install tip shows where install is offered and stays hidden once closed', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  const offerInstall = () =>
    page.evaluate(() => {
      const e = new Event('beforeinstallprompt') as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
      e.prompt = async () => {};
      e.userChoice = Promise.resolve({ outcome: 'dismissed' });
      window.dispatchEvent(e);
    });
  await offerInstall();
  const tip = page.getByRole('complementary', { name: 'Install ConvertIt' });
  await expect(tip).toBeVisible();
  await expectNoSeriousA11yIssues(page);
  await tip.getByRole('button', { name: 'Hide this tip' }).click();
  await expect(tip).toBeHidden();
  await page.reload();
  await expect(page.locator('h1')).toBeVisible();
  await offerInstall();
  await expect(page.getByRole('button', { name: 'Install app' })).toBeVisible();
  await expect(tip).toBeHidden();
});

test('help page: steps for every device, this one first, keyboard and axe clean', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Open with ConvertIt' }).click();
  await expect(page).toHaveURL(/\/help\/open-files$/);
  await expect(page).toHaveTitle(/Open files from other apps/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Open files from other apps');
  const headings = page.getByRole('heading', { level: 2 });
  await expect(headings).toHaveCount(3);
  await expect(headings.first()).toContainText('This device');
  await expect(page.getByText('Save to Files')).toBeVisible();
  await expectNoSeriousA11yIssues(page);
  // Keyboard: Tab reaches the "Browse all tools" link and Enter follows it.
  const browse = page.getByRole('link', { name: 'Browse all tools' });
  for (let i = 0; i < 30 && !(await browse.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(browse).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/tools$/);
});
