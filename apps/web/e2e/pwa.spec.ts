import { test, expect, type Page } from '@playwright/test';

/** Open the app until the service worker controls it, with its assets cached. */
async function controlledByWorker(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  // Load once more through the worker, so the shell and its chunks are cached.
  await page.reload();
  await expect(page.locator('h1')).toBeVisible();
}

async function share(page: Page, form: { files?: { name: string; type: string; text: string }[]; text?: string }): Promise<void> {
  await page.evaluate(async ({ files, text }) => {
    const body = new FormData();
    for (const f of files ?? []) body.append('files', new File([f.text], f.name, { type: f.type }));
    if (text) body.append('text', text);
    await fetch('/share-target', { method: 'POST', body });
  }, form);
  await page.goto('/share');
}

test.describe('Installed app (service worker)', () => {
  test('every build stamps the worker, so deploys are offered as updates', async ({ request }) => {
    const sw = await (await request.get('/sw.js')).text();
    expect(sw).not.toContain('__BUILD_ID__');
    expect(sw).toMatch(/const BUILD_ID = "[0-9a-f]{12}"/);
    expect(sw).not.toContain('self.skipWaiting()),'); // Install no longer takes over open tabs.
  });

  test('reloading offline still opens the app and says what works', async ({ page, context }) => {
    await controlledByWorker(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('h1')).toContainText('Convert any file');
    await expect(page.getByText("You're offline.")).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText("You're offline.")).toBeHidden();
  });

  test('a shared CSV opens in a tool with the file queued', async ({ page }) => {
    await controlledByWorker(page);
    await share(page, { files: [{ name: 'team.csv', type: 'text/csv', text: 'name,role\nAda,Engineer' }] });
    await expect(page).toHaveURL(/\/tools\/csv-to-[a-z]+$/);
    await expect(page.getByText('team.csv').first()).toBeVisible();
  });

  test('a shared YouTube link opens the downloader', async ({ page }) => {
    await controlledByWorker(page);
    await share(page, { text: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    await expect(page).toHaveURL(/\/tools\/youtube$/);
  });
});
