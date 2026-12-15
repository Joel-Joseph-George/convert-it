import { test, expect } from '@playwright/test';

test.describe('ConvertIt E2E Flows (Section 13)', () => {
  test('1. Home: Choosing a photo suggests tools and opens the image editor', async ({ page }) => {
    await page.goto('/');

    // 1×1 transparent PNG
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64'
    );
    await page.locator('input[aria-label="Choose files"]').setInputFiles({
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: png,
    });

    await expect(page.getByText('What would you like to do with it?')).toBeVisible();
    await page.getByRole('button', { name: /^Crop/ }).click();

    await expect(page).toHaveURL(/\/tools\/image-editor$/);
    await expect(page.locator('h1')).toContainText('Image editor');
    await expect(page.getByText('photo.png', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Download/ })).toBeVisible();
  });

  test('1b. YouTube tool: Paste invalid URL shows ErrorAlert', async ({ page }) => {
    await page.goto('/tools/youtube');

    const input = page.locator('input[placeholder*="YouTube link"]');
    await expect(input).toBeVisible();

    await input.fill('https://example.com/not-youtube');
    await input.press('Enter');

    const alert = page.locator('div[role="alert"]');
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("look like a YouTube link");
  });

  test('2. All Tools: Search and filter categories', async ({ page }) => {
    await page.goto('/tools');

    // Verify tools directory renders
    const heading = page.locator('h1');
    await expect(heading).toContainText(/All tools/i);

    // Search for "spreadsheet"
    const searchInput = page.locator('input[placeholder*="Search tools"]');
    await searchInput.fill('spreadsheet');

    // Verify filtered tool cards
    const cards = page.locator('a[href^="/tools/"]');
    await expect(cards.first()).toBeVisible();
    const count = await cards.count();
    expect(count).toBeGreaterThan(0);

    // Clear search and click the "Video & Audio" category chip
    await searchInput.fill('');
    const mediaChip = page.locator('button', { hasText: /^Video & Audio$/ });
    await mediaChip.click();

    // Verify audio converter card appears
    await expect(page.locator('text=Audio Converter')).toBeVisible();
  });

  test('3. Browser Conversion End-to-End: CSV to JSON', async ({ page }) => {
    await page.goto('/tools/csv-to-json');

    // Verify tool page loaded
    await expect(page.locator('h1')).toContainText('CSV to JSON');

    // Create and attach a mock CSV file
    const csvContent = 'name,role,level\nAlice,Engineer,Senior\nBob,Designer,Lead';
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: 'team.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csvContent),
    });

    // Verify file row appears in queue with ready status
    await expect(page.getByText('team.csv', { exact: true })).toBeVisible();

    // Click Convert button
    const convertBtn = page.locator('button', { hasText: /^Convert/ });
    await expect(convertBtn).toBeEnabled();
    await convertBtn.click();

    // Verify conversion succeeds locally in browser
    const downloadBtn = page.locator('button', { hasText: /^Download$/ });
    await expect(downloadBtn).toBeVisible({ timeout: 10000 });
  });

  test('4. Theme Toggle: Persists across reload and updates localStorage', async ({ page }) => {
    await page.goto('/');

    // Theme toggle button
    const themeBtn = page.locator('button[aria-label*="theme"]');
    await expect(themeBtn).toBeVisible();

    // Read initial theme on html class
    const initialIsDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark')
    );

    // Click theme toggle
    await themeBtn.click();

    // Verify class flipped
    const updatedIsDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark')
    );
    expect(updatedIsDark).toBe(!initialIsDark);

    // Verify localStorage has persisted
    const storedTheme = await page.evaluate(() =>
      localStorage.getItem('convertit_theme')
    );
    expect(storedTheme).toBe(updatedIsDark ? 'dark' : 'light');

    // Reload page and check persistence
    await page.reload();
    const persistedIsDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark')
    );
    expect(persistedIsDark).toBe(updatedIsDark);
  });

  test('5. Mobile Viewport: Layout displays cleanly without horizontal overflow', async ({ page }) => {
    // 390px mobile viewport (iPhone 14 width)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    // Verify no horizontal document overflow
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(390);

    // Check top bar brand renders
    await expect(page.getByRole('link', { name: 'ConvertIt', exact: true })).toBeVisible();

    // Navigate to /tools on mobile
    await page.goto('/tools');
    const toolsScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(toolsScrollWidth).toBeLessThanOrEqual(390);

    // Check tool cards render in single column
    await expect(page.locator('h1')).toContainText(/All tools/i);
  });
});

test('asks for the access code when the server requires one', async ({ page }) => {
  await page.route('**/api/health', (route) =>
    route.fulfill({ json: { status: 'ok', version: 'test', uptimeSec: 1, ytdlpVersion: null, queue: { running: 0, queued: 0 } } })
  );
  await page.route('**/api/limits', (route) =>
    route.fulfill({
      json: {
        maxUploadMB: 100, ytMaxDurationMin: 60, ytMaxFilesizeMB: 500, ytMaxHeight: 1080,
        accessCodeRequired: true, youtubeEnabled: true,
        concurrency: { heavy: 1, youtube: 1, light: 2 }, maxQueueLength: 10,
      },
    })
  );
  await page.goto('/tools/youtube');
  const dialog = page.getByRole('dialog', { name: 'Access code' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Access code').fill('secret-test-code');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('convertit_access_code'))).toBe('secret-test-code');
});
