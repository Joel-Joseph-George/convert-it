import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/**
 * The pre-1.0 screen check: the app on ten screens, from a small phone to a
 * 4K TV. On each: the home page, the tool list, a converter, a simple tool
 * and a custom page must fit the width (no sideways scrolling, nothing cut
 * off), keep the header and main heading on screen, log no errors, and finish
 * one real conversion.
 */

const SCREENS = [
  { name: 'small phone (iPhone SE 1st gen)', width: 320, height: 568, touch: true },
  { name: 'phone (iPhone SE)', width: 375, height: 667, touch: true },
  { name: 'phone (iPhone 15)', width: 393, height: 852, touch: true },
  { name: 'large phone (Pixel 7 Pro)', width: 412, height: 892, touch: true },
  { name: 'phone landscape', width: 852, height: 393, touch: true },
  { name: 'tablet portrait (iPad)', width: 768, height: 1024, touch: true },
  { name: 'tablet landscape (iPad Pro)', width: 1366, height: 1024, touch: true },
  { name: 'laptop', width: 1280, height: 800, touch: false },
  { name: 'desktop (1080p)', width: 1920, height: 1080, touch: false },
  { name: 'TV (4K)', width: 3840, height: 2160, touch: false },
] as const;

const PAGES = ['/', '/tools', '/tools/image-convert', '/tools/color-converter', '/tools/json-formatter', '/tools/merge-videos', '/tools/pdf-editor'];

test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/, (route) => route.abort());
});

/** Elements wider than the screen or sticking out past its right edge. */
async function overflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > width + 1) out.push(`page scrolls sideways: ${document.documentElement.scrollWidth} > ${width}`);
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      const style = getComputedStyle(el);
      if (style.position === 'fixed' || style.visibility === 'hidden' || style.display === 'none') continue;
      // Content inside a scroll box (tables, code) may be wider than the screen.
      let scroller = el.parentElement;
      let inScroller = false;
      while (scroller && scroller !== document.body) {
        const o = getComputedStyle(scroller).overflowX;
        if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') {
          inScroller = true;
          break;
        }
        scroller = scroller.parentElement;
      }
      if (inScroller) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && (r.right > width + 1 || r.left < -1)) {
        out.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${String(el.className).slice(0, 60)} → ${Math.round(r.left)}..${Math.round(r.right)}`);
        if (out.length > 5) break;
      }
    }
    return out;
  });
}

for (const screen of SCREENS) {
  test.describe(`${screen.name} ${screen.width}×${screen.height}`, () => {
    test.use({ viewport: { width: screen.width, height: screen.height }, hasTouch: screen.touch, isMobile: screen.touch && screen.width < 1000 });

    test('every main page fits and renders', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      for (const path of PAGES) {
        await page.goto(path);
        await expect(page.locator('h1').first()).toBeVisible();
        await expect(page).not.toHaveTitle(/not found/i);
        await expect(page.getByRole('banner')).toBeInViewport();
        expect(await overflow(page), `${path} at ${screen.width}px`).toEqual([]);
      }
      expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
    });

    test('a real conversion works', async ({ page }) => {
      await page.goto('/tools/image-convert');
      const base64 = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 96;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#4f46e5';
          ctx.fillRect(0, 0, 96, 64);
        }
        const data = canvas.toDataURL('image/png');
        return data.slice(data.indexOf(',') + 1);
      });
      await page.locator('input[type=file]').first().setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') });
      await page.getByRole('button', { name: 'JPG', exact: true }).click();
      const convert = page.getByRole('button', { name: /^Convert/ });
      await convert.scrollIntoViewIfNeeded();
      await convert.click();
      const button = page.getByRole('button', { name: 'Download', exact: true });
      await expect(button).toBeVisible({ timeout: 60_000 });
      const pending = page.waitForEvent('download');
      await button.click();
      const d = await pending;
      const bytes = await readFile((await d.path()) ?? '');
      expect(d.suggestedFilename()).toBe('photo.jpg');
      expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xff, 0xd8, 0xff]);
      expect(await overflow(page)).toEqual([]);
    });
  });
}
