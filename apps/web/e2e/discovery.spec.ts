import { test, expect } from '@playwright/test';

test.describe('Finding tools', () => {
  test('star a tool, see it on the home page and first in the palette', async ({ page }) => {
    await page.goto('/tools');
    await page.getByRole('button', { name: 'Add Compress PDF to favorites' }).click();
    await expect(page.getByRole('button', { name: 'Remove Compress PDF from favorites' })).toHaveAttribute('aria-pressed', 'true');

    await page.goto('/');
    const yours = page.getByRole('region', { name: 'Your tools' });
    await expect(yours.getByRole('link', { name: /Compress PDF/ })).toBeVisible();

    await page.getByRole('button', { name: 'Search tools and actions' }).click();
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await expect(palette.getByRole('option').first()).toHaveText(/Compress PDF/);
    await palette.getByRole('combobox').fill('sign');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/tools\/sign-pdf$/);
    await expect(palette).toBeHidden();
  });

  test('Ctrl+K opens the palette on any page; ? lists shortcuts', async ({ page }) => {
    await page.goto('/tools/csv-to-json');
    // Wait for the app to render so its key handlers are attached.
    await expect(page.locator('h1')).toContainText('CSV to JSON');
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('tool pages show related tools; old category links still work', async ({ page }) => {
    await page.goto('/tools/compress-pdf');
    await expect(page.getByRole('region', { name: 'Related tools' }).getByRole('link')).not.toHaveCount(0);

    await page.goto('/tools?category=audio');
    await expect(page.getByRole('button', { name: 'Video & Audio' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('link', { name: 'Audio Converter' })).toBeVisible();
  });
});
