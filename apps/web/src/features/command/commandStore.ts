import { create } from 'zustand';

interface CommandState {
  paletteOpen: boolean;
  shortcutsOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
}

/**
 * What had focus before a site-wide dialog opened. These dialogs open from the
 * keyboard, without a Radix trigger, so Radix can't return focus by itself.
 */
let focusBeforeOpen: HTMLElement | null = null;

function rememberFocus(state: CommandState): void {
  if (state.paletteOpen || state.shortcutsOpen) return; // Switching dialogs: keep the first one.
  focusBeforeOpen = document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

/** Use as a dialog's onCloseAutoFocus: put focus back where it was. */
export function restoreFocus(event: Event): void {
  const { paletteOpen, shortcutsOpen } = useCommandStore.getState();
  if (paletteOpen || shortcutsOpen) return; // Another site-wide dialog took over.
  event.preventDefault();
  const target = focusBeforeOpen;
  focusBeforeOpen = null;
  if (target?.isConnected) target.focus();
}

/** Which of the site-wide dialogs (command palette, shortcuts) is open. */
export const useCommandStore = create<CommandState>((set, get) => ({
  paletteOpen: false,
  shortcutsOpen: false,
  setPaletteOpen: (paletteOpen) => {
    if (paletteOpen) rememberFocus(get());
    set({ paletteOpen, ...(paletteOpen ? { shortcutsOpen: false } : {}) });
  },
  setShortcutsOpen: (shortcutsOpen) => {
    if (shortcutsOpen) rememberFocus(get());
    set({ shortcutsOpen, ...(shortcutsOpen ? { paletteOpen: false } : {}) });
  },
}));
