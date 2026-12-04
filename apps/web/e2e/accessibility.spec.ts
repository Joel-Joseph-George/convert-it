import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { GROUP_TOOLS } from '../src/features/registry/groups';

/** Pages the issue (#32) asks us to keep clean, in both themes. */
const PAGES: { name: string; path: string; ready: (page: Page) => Promise<void> }[] = [
  { name: 'home', path: '/', ready: (p) => expect(p.locator('h1')).toContainText('Convert any file') },
  { name: 'all tools', path: '/tools', ready: (p) => expect(p.locator('h1')).toContainText('All tools') },
  { name: 'converter', path: '/tools/csv-to-json', ready: (p) => expect(p.locator('h1')).toContainText('CSV to JSON') },
  { name: 'image editor', path: '/tools/image-editor', ready: (p) => expect(p.locator('h1')).toContainText('Image editor') },
  { name: 'chat with PDF', path: '/tools/chat-pdf', ready: (p) => expect(p.locator('h1')).toContainText('Chat with PDF') },
  { name: 'YouTube', path: '/tools/youtube', ready: (p) => expect(p.locator('h1')).toContainText('YouTube downloader') },
  // Every tool added through the group files (#64–#68).
  ...GROUP_TOOLS.map((t) => ({
    name: t.name,
    path: `/tools/${t.id}`,
    ready: (p: Page) => expect(p.locator('main h1').first()).toBeVisible(),
  })),
];

for (const theme of ['light', 'dark'] as const) {
  for (const { name, path, ready } of PAGES) {
    test(`${name} has no serious accessibility issues (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('convertit_theme', t), theme);
      await page.goto(path);
      await ready(page);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const serious = results.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 5).map((n) => n.target.join(' ')).join('\n  ')}`);
      expect(serious, serious.join('\n')).toEqual([]);
    });
  }
}
