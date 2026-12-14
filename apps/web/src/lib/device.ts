import * as React from 'react';

export type Platform = 'mac' | 'ios' | 'android' | 'windows' | 'chromeos' | 'linux' | 'other';

interface NavigatorLike {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  userAgentData?: { platform?: string };
}

/**
 * The visitor's operating system, from User-Agent Client Hints where the
 * browser has them (Chromium), else the user-agent string.
 */
export function detectPlatform(
  nav: NavigatorLike | undefined = typeof navigator === 'undefined' ? undefined : navigator,
): Platform {
  if (!nav) return 'other';
  const hint = nav.userAgentData?.platform?.toLowerCase() ?? '';
  if (hint) {
    if (hint === 'macos') return 'mac';
    if (hint === 'ios') return 'ios';
    if (hint === 'android') return 'android';
    if (hint === 'windows') return 'windows';
    if (hint === 'chrome os' || hint === 'chromeos') return 'chromeos';
    if (hint === 'linux') return 'linux';
  }
  const ua = `${nav.userAgent ?? ''} ${nav.platform ?? ''}`;
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  // iPadOS asks for desktop sites as "Macintosh"; only the touch points give it away.
  if (/Mac/i.test(ua)) return (nav.maxTouchPoints ?? 0) > 1 ? 'ios' : 'mac';
  if (/Win/i.test(ua)) return 'windows';
  if (/CrOS/i.test(ua)) return 'chromeos';
  if (/Linux/i.test(ua)) return 'linux';
  return 'other';
}

/** True on Apple devices, where the shortcut key is ⌘ rather than Ctrl. */
export function isApple(platform: Platform = detectPlatform()): boolean {
  return platform === 'mac' || platform === 'ios';
}

// A phone or a tablet without a mouse or trackpad is touch-only: no drag and
// drop from a file manager, no hover, no keyboard shortcuts. A trackpad or mouse
// (laptops, iPad with Magic Keyboard, Android with a mouse) counts as desktop input.
const KEYBOARD_QUERY = '(any-pointer: fine)';

export function hasFinePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia(KEYBOARD_QUERY).matches;
}

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(KEYBOARD_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/**
 * True with a mouse or trackpad: drag and drop, hover and keyboard shortcuts make sense.
 * Updates when one is connected or removed.
 */
export function useFinePointer(): boolean {
  return React.useSyncExternalStore(subscribe, hasFinePointer, () => true);
}
