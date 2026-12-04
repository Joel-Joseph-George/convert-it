import { test, expect } from '@playwright/test';

test('the tab title follows the page while you move around the app', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/^ConvertIt — /);
  await page.goto('/tools');
  await expect(page).toHaveTitle(/^All tools — \d+ free file tools \| ConvertIt$/);
  await page.getByRole('link', { name: /PDF to Word/ }).first().click();
  await expect(page).toHaveURL(/\/tools\/pdf-to-word$/);
  await expect(page).toHaveTitle('PDF to Word — free, no upload | ConvertIt');
  // An old URL shows the tool that replaced it, with that tool's title.
  await page.goto('/tools/merge-pdf');
  await expect(page).toHaveURL(/\/tools\/pdf-editor$/);
  await expect(page).toHaveTitle('PDF Editor — free, no upload | ConvertIt');
  // An unknown tool says so instead of keeping the last tool's title.
  await page.goto('/tools/no-such-tool');
  await expect(page.getByRole('heading', { name: 'Unknown Converter' })).toBeVisible();
  await expect(page).toHaveTitle('Tool not found | ConvertIt');
});
