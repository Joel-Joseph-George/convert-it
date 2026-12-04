import * as React from 'react';
import { isTextTarget } from '@/lib/usePasteFiles';
import { useCommandStore } from './commandStore';

/** ⌘K / Ctrl+K opens the command palette anywhere; "?" opens the shortcuts list. */
export function useGlobalShortcuts(): void {
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const { paletteOpen, setPaletteOpen, setShortcutsOpen } = useCommandStore.getState();
      // A page can claim the key first (Chat with PDF jumps to its question box).
      if (e.defaultPrevented) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(!paletteOpen);
        return;
      }
      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTextTarget(e.target)) {
        // Leave other dialogs (access code) alone.
        if (document.querySelector('[role="dialog"]')) return;
        e.preventDefault();
        setShortcutsOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
