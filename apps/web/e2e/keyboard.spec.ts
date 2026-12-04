import { test, expect, type Page } from '@playwright/test';
import { TOOLS } from '../src/features/registry/tools';

/**
 * Keyboard-only pass over every tool page (#32): the skip link jumps to the
 * content, and each Tab stop inside the page is visible, has a name and shows
 * a focus ring. Tools added to the registry are checked automatically.
 */

type Stop = { tag: string; name: string; visible: boolean; ring: boolean; inMain: boolean };

/** What the element that has focus looks like to a keyboard user. */
async function focusedStop(page: Page): Promise<Stop | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const box = el.getBoundingClientRect();
    const hasRing = (node: Element): boolean => {
      const s = getComputedStyle(node);
      const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
      return outline || (s.boxShadow !== 'none' && s.boxShadow !== '');
    };
    // A ring on the element, or on a wrapper that shows it with :focus-within
    // (e.g. a drop zone around a visually hidden file input).
    let ring = hasRing(el);
    for (let p = el.parentElement, i = 0; !ring && p && i < 3; p = p.parentElement, i++) {
      ring = p.matches(':focus-within') && hasRing(p);
    }
    const labelled = (el as HTMLInputElement).labels?.[0]?.textContent ?? '';
    const ids = el.getAttribute('aria-labelledby');
    const byIds = ids ? ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '';
    const name = (
      el.getAttribute('aria-label') || byIds || labelled || el.getAttribute('title') ||
      (el as HTMLInputElement).placeholder || el.textContent || ''
    ).trim();
    const sr = box.width <= 1 || box.height <= 1;
    const parentBox = el.parentElement?.getBoundingClientRect();
    return {
      tag: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}`,
      name: name.slice(0, 60),
      visible: !sr || Boolean(parentBox && parentBox.width > 1 && parentBox.height > 1),
      ring,
      inMain: Boolean(el.closest('main')),
    };
  });
}

test.describe('keyboard only', () => {
  for (const tool of TOOLS) {
    test(`${tool.name} can be used with the keyboard`, async ({ page }) => {
      await page.goto(`/tools/${tool.id}`);
      await expect(page.locator('main h1').first()).toBeVisible();

      // First Tab: the skip link; Enter moves focus into the page content.
      await page.keyboard.press('Tab');
      await expect(page.locator(':focus')).toHaveText('Skip to content');
      await page.keyboard.press('Enter');
      await expect(page.locator('main')).toBeFocused();

      const problems: string[] = [];
      let reached = 0;
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press('Tab');
        const stop = await focusedStop(page);
        if (!stop || !stop.inMain) break;
        reached++;
        const where = `${stop.tag} "${stop.name}"`;
        if (!stop.visible) problems.push(`hidden focus stop: ${where}`);
        if (!stop.name) problems.push(`focus stop without a name: ${stop.tag}`);
        if (!stop.ring) problems.push(`no focus ring: ${where}`);
      }
      expect(reached, 'Tab reaches at least one control in the page').toBeGreaterThan(0);
      expect(problems, problems.join('\n')).toEqual([]);
    });
  }
});
