import { detectPlatform, hasFinePointer, isApple, useFinePointer, type Platform } from '@/lib/device';

export { detectPlatform, isApple, type Platform };

export function modKey(platform: Platform = detectPlatform()): string {
  return isApple(platform) ? '⌘' : 'Ctrl';
}

/**
 * A shortcut as the platform writes it: "⌘K" on Apple, "Ctrl+K" elsewhere.
 * 'mod' stands for ⌘ or Ctrl.
 */
export function shortcutLabel(keys: readonly string[], platform: Platform = detectPlatform()): string {
  const labels = keys.map((key) => keyLabel(key, platform));
  return isApple(platform) ? labels.join('') : labels.join('+');
}

/** Keyboard shortcut hints only show where there is a mouse or trackpad (and so, usually, a keyboard). */
export const hasShortcutKeyboard = hasFinePointer;
export const useShortcutHints = useFinePointer;

export interface Shortcut {
  /** Keys pressed together, e.g. ['mod', 'K']. 'mod' shows as ⌘ or Ctrl. */
  keys: string[];
  description: string;
}

/**
 * Every keyboard shortcut on the site. The shortcuts dialog lists these, so
 * add a new shortcut here when you add it to the code.
 */
export const SHORTCUTS: readonly Shortcut[] = [
  {
    keys: ['mod', 'K'],
    description: 'Open the command palette: find a tool or run an action',
  },
  {
    keys: ['mod', 'K'],
    description: 'In Chat with PDF: jump to the question box (press again for the palette)',
  },
  { keys: ['mod', 'F'], description: 'In the PDF Viewer: search the PDF (Enter for the next match)' },
  { keys: ['?'], description: 'Show keyboard shortcuts' },
  {
    keys: ['mod', 'V'],
    description: 'Paste files from the clipboard on the home page or a tool page',
  },
  { keys: ['↑', '↓'], description: 'Move through command palette results' },
  { keys: ['Enter'], description: 'Open the selected result' },
  { keys: ['Esc'], description: 'Close a dialog' },
];

export function keyLabel(key: string, platform: Platform = detectPlatform()): string {
  return key === 'mod' ? modKey(platform) : key;
}
