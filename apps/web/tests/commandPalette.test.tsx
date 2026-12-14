import { describe, it, expect, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fuzzyMatch, rankPaletteTools } from '@/features/command/rankTools';
import { scoreTool } from '@/features/registry/search';
import { TOOLS } from '@/features/registry/tools';
import { toggleFavorite, readFavoriteTools } from '@/features/home/favoriteTools';
import { recordToolVisit, readRecentTools } from '@/features/home/recentTools';
import { clearStoredData } from '@/features/command/clearStoredData';
import { ShortcutsDialog } from '@/features/command/ShortcutsDialog';
import { useCommandStore } from '@/features/command/commandStore';
import { useGlobalShortcuts } from '@/features/command/useGlobalShortcuts';
import { SHORTCUTS } from '@/features/command/shortcuts';

describe('palette ranking', () => {
  it('matches letters in order for typos and abbreviations', () => {
    expect(fuzzyMatch('Compress PDF', 'cmprs pdf')).toBe(true);
    expect(fuzzyMatch('Compress PDF', 'pdfc')).toBe(false);
  });

  it('finds tools by keyword and by loose spelling', () => {
    expect(rankPaletteTools('compress pdf', [], [])[0]?.id).toBe('compress-pdf');
    expect(rankPaletteTools('cmprspdf', [], []).map((t) => t.id)).toContain('compress-pdf');
  });

  it('ranks favorites and recent tools higher', () => {
    const plain = rankPaletteTools('pdf', [], []).map((t) => t.id);
    // The last tool that matches by name, keyword or description (not only by loose spelling).
    const last = [...plain].reverse().find((id) => TOOLS.some((t) => t.id === id && scoreTool(t, 'pdf') > 0)) ?? '';
    const boosted = rankPaletteTools('pdf', [last], [last]).map((t) => t.id);
    expect(boosted.indexOf(last)).toBeLessThan(plain.indexOf(last));
  });
});

describe('favorites and recent tools', () => {
  beforeEach(() => localStorage.clear());

  it('toggles a favorite on and off', () => {
    expect(toggleFavorite('compress-pdf')).toBe(true);
    expect(readFavoriteTools()).toEqual(['compress-pdf']);
    expect(toggleFavorite('compress-pdf')).toBe(false);
    expect(readFavoriteTools()).toEqual([]);
  });

  it('Clear stored data forgets favorites and recent tools', async () => {
    toggleFavorite('compress-pdf');
    recordToolVisit('csv-to-json');
    await clearStoredData();
    expect(readFavoriteTools()).toEqual([]);
    expect(readRecentTools()).toEqual([]);
  });
});

function ShortcutsHarness(): React.ReactElement {
  useGlobalShortcuts();
  return (
    <>
      <button type="button">before</button>
      <input aria-label="field" />
      <ShortcutsDialog />
    </>
  );
}

describe('keyboard shortcuts', () => {
  beforeEach(() => act(() => useCommandStore.setState({ paletteOpen: false, shortcutsOpen: false })));

  it('"?" opens the shortcuts list, Esc closes it and returns focus', async () => {
    render(<ShortcutsHarness />);
    const before = screen.getByRole('button', { name: 'before' });
    before.focus();
    fireEvent.keyDown(before, { key: '?' });
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    for (const s of SHORTCUTS) expect(dialog).toHaveTextContent(s.description);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    // Radix moves focus on unmount after a tick.
    await waitFor(() => expect(document.activeElement).toBe(before));
  });

  it('"?" typed in a text field is left alone', () => {
    render(<ShortcutsHarness />);
    fireEvent.keyDown(screen.getByLabelText('field'), { key: '?' });
    expect(useCommandStore.getState().shortcutsOpen).toBe(false);
  });

  it('Ctrl+K opens and closes the palette', () => {
    render(<ShortcutsHarness />);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(useCommandStore.getState().paletteOpen).toBe(true);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(useCommandStore.getState().paletteOpen).toBe(false);
  });
});

describe('access code dialog focus', () => {
  it('returns focus to where it was when closed', async () => {
    const { AccessCodeDialog } = await import('@/features/settings/AccessCodeDialog');
    const { useSettingsStore } = await import('@/features/settings/settingsStore');
    render(
      <>
        <button type="button">server tool</button>
        <AccessCodeDialog />
      </>
    );
    const before = screen.getByRole('button', { name: 'server tool' });
    before.focus();
    act(() => useSettingsStore.getState().promptAccessCode());
    const dialog = await screen.findByRole('dialog', { name: 'Access code' });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Access code');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(before));
  });
});
