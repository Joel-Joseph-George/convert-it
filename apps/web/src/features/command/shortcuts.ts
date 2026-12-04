/** True on Apple devices, where the shortcut key is ⌘ rather than Ctrl. */
export function isApple(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export function modKey(): string {
  return isApple() ? '⌘' : 'Ctrl';
}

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
  { keys: ['mod', 'K'], description: 'Open the command palette: find a tool or run an action' },
  { keys: ['mod', 'K'], description: 'In Chat with PDF: jump to the question box (press again for the palette)' },
  { keys: ['?'], description: 'Show keyboard shortcuts' },
  { keys: ['mod', 'V'], description: 'Paste files from the clipboard on the home page or a tool page' },
  { keys: ['↑', '↓'], description: 'Move through command palette results' },
  { keys: ['Enter'], description: 'Open the selected result' },
  { keys: ['Esc'], description: 'Close a dialog' },
];

export function keyLabel(key: string): string {
  return key === 'mod' ? modKey() : key;
}
