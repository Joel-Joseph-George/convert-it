import { test, expect, devices } from '@playwright/test';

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

test.describe('Shortcut hints follow the device', () => {
  test('Windows shows Ctrl+K', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Search tools and actions, Ctrl+K' })).toBeVisible();
    await expect(page.getByText('or paste with')).toBeVisible();
  });

  test.describe('on a Mac', () => {
    test.use({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
    });
    test('shows ⌘K and ⌘V', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Search tools and actions, ⌘K' })).toBeVisible();
      await expect(page.locator('kbd', { hasText: '⌘V' })).toBeVisible();
    });
  });

  test.describe('on a phone', () => {
    // Pixel 7 emulation, minus its browser choice, which can't change inside a file.
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
    test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
    test('shows no keyboard hints', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Search tools and actions', exact: true })).toBeVisible();
      await expect(page.locator('kbd')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Keyboard shortcuts' })).toHaveCount(0);
    });
  });
});

test.describe('Touch-only wording on a phone', () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test('the home page and tool drop zones say "choose", not "drop"', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Choose any file to get started')).toBeVisible();
    await expect(page.getByText(/drop/i)).toHaveCount(0);

    await page.goto('/tools/compress-pdf');
    await expect(page.getByText(/Choose .* from your device/)).toBeVisible();
    await expect(page.getByText(/drag and drop/i)).toHaveCount(0);
  });
});
