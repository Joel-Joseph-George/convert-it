import { describe, expect, it, vi, afterEach } from 'vitest';
import { detectPlatform, keyLabel, modKey, shortcutLabel } from '@/features/command/shortcuts';
import { hasFinePointer } from '@/lib/device';

const UA = {
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  android:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  chromeos:
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
};

describe('detectPlatform', () => {
  it.each([
    ['mac', UA.mac, 0],
    ['ios', UA.iphone, 5],
    ['android', UA.android, 5],
    ['windows', UA.windows, 0],
    ['chromeos', UA.chromeos, 0],
    ['linux', UA.linux, 0],
  ] as const)('%s from the user agent', (expected, userAgent, maxTouchPoints) => {
    expect(detectPlatform({ userAgent, maxTouchPoints })).toBe(expected);
  });

  it('treats an iPad asking for the desktop site as iOS, not a Mac', () => {
    expect(detectPlatform({ userAgent: UA.mac, maxTouchPoints: 5 })).toBe('ios');
  });

  it('prefers client hints when the browser has them', () => {
    expect(
      detectPlatform({
        userAgent: UA.linux,
        userAgentData: { platform: 'Android' },
      }),
    ).toBe('android');
    expect(
      detectPlatform({
        userAgent: UA.windows,
        userAgentData: { platform: 'macOS' },
      }),
    ).toBe('mac');
  });

  it('falls back to "other" for an unknown system', () => {
    expect(detectPlatform({ userAgent: 'SomeBrowser/1.0' })).toBe('other');
  });
});

describe('shortcut labels', () => {
  it('writes Apple shortcuts with ⌘ and no plus', () => {
    expect(modKey('mac')).toBe('⌘');
    expect(shortcutLabel(['mod', 'K'], 'mac')).toBe('⌘K');
    expect(shortcutLabel(['mod', 'V'], 'ios')).toBe('⌘V');
  });

  it('writes Windows, Linux, ChromeOS and Android shortcuts as Ctrl+key', () => {
    for (const platform of ['windows', 'linux', 'chromeos', 'android', 'other'] as const) {
      expect(shortcutLabel(['mod', 'K'], platform)).toBe('Ctrl+K');
    }
  });

  it('leaves plain keys alone', () => {
    expect(keyLabel('Esc', 'mac')).toBe('Esc');
    expect(shortcutLabel(['?'], 'windows')).toBe('?');
  });
});

describe('hasFinePointer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is false on a touch-only device and true with a mouse or trackpad', () => {
    const matchMedia = vi.fn((query: string) => ({
      matches: false,
      media: query,
    }));
    vi.stubGlobal('matchMedia', matchMedia);
    expect(hasFinePointer()).toBe(false);
    expect(matchMedia).toHaveBeenCalledWith('(any-pointer: fine)');

    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(hasFinePointer()).toBe(true);
  });
});
