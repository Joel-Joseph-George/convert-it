import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useNavigate } from '@tanstack/react-router';
import { Home, Keyboard, LayoutGrid, type LucideIcon, Search, SunMoon, Trash2 } from 'lucide-react';
import { TOOLS, getToolById } from '@/features/registry/tools';
import { fuzzyMatch, rankPaletteTools } from './rankTools';
import type { ToolDefinition } from '@/features/registry/types';
import { useFavoriteTools } from '@/features/home/favoriteTools';
import { useRecentTools } from '@/features/home/recentTools';
import { toggleTheme } from '@/features/settings/settingsStore';
import { iconForTool } from '@/components/tool/toolIcons';
import { cn } from '@/lib/utils';
import { restoreFocus, useCommandStore } from './commandStore';
import { CLEAR_STORED_DATA_CONFIRM, clearStoredData } from './clearStoredData';
import { shortcutLabel, useShortcutHints } from './shortcuts';

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  keywords?: string;
  run: () => void;
}

const MAX_TOOL_RESULTS = 8;

export function CommandPalette(): React.ReactElement {
  const open = useCommandStore((s) => s.paletteOpen);
  const setOpen = useCommandStore((s) => s.setPaletteOpen);
  const setShortcutsOpen = useCommandStore((s) => s.setShortcutsOpen);
  const showHints = useShortcutHints();
  const navigate = useNavigate();
  const favorites = useFavoriteTools();
  const recent = useRecentTools();
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const items = React.useMemo<PaletteItem[]>(() => {
    const toolItem = (group: string) => (tool: ToolDefinition): PaletteItem => ({
      id: `tool:${tool.id}`,
      group,
      label: tool.name,
      hint: tool.engine.kind === 'server' ? 'Uses our server' : undefined,
      icon: iconForTool(tool),
      run: () => {
        setOpen(false);
        void navigate({ to: '/tools/$toolId', params: { toolId: tool.id } });
      },
    });
    const actions: PaletteItem[] = [
      { id: 'go:tools', group: 'Actions', label: 'Go to All tools', icon: LayoutGrid, keywords: 'browse list', run: () => { setOpen(false); void navigate({ to: '/tools' }); } },
      { id: 'go:home', group: 'Actions', label: 'Go to the home page', icon: Home, keywords: 'start', run: () => { setOpen(false); void navigate({ to: '/' }); } },
      { id: 'theme', group: 'Actions', label: 'Switch light or dark theme', icon: SunMoon, keywords: 'toggle dark mode light mode appearance', run: () => toggleTheme() },
      { id: 'shortcuts', group: 'Actions', label: 'Keyboard shortcuts', icon: Keyboard, keywords: 'keys help', run: () => setShortcutsOpen(true) },
      {
        id: 'clear',
        group: 'Actions',
        label: 'Clear stored data',
        hint: 'Favorites, recent tools, history',
        icon: Trash2,
        keywords: 'delete forget privacy reset history',
        run: () => {
          if (!window.confirm(CLEAR_STORED_DATA_CONFIRM)) return;
          setOpen(false);
          void clearStoredData();
        },
      },
    ];

    const q = query.trim();
    if (!q) {
      const seen = new Set<string>();
      const take = (ids: readonly string[]): ToolDefinition[] =>
        ids
          .filter((id) => !seen.has(id))
          .map((id) => getToolById(id))
          .filter((t): t is ToolDefinition => Boolean(t))
          .map((t) => (seen.add(t.id), t));
      const favTools = take(favorites);
      const recentTools = take(recent);
      const popular = take(TOOLS.filter((t) => t.popular).map((t) => t.id)).slice(0, Math.max(0, 6 - recentTools.length));
      return [
        ...favTools.map(toolItem('Favorites')),
        ...recentTools.map(toolItem('Recent')),
        ...popular.map(toolItem('Popular')),
        ...actions,
      ];
    }
    const tools = rankPaletteTools(q, favorites, recent).slice(0, MAX_TOOL_RESULTS);
    const lower = q.toLowerCase();
    const matchingActions = actions.filter(
      (a) => `${a.label} ${a.keywords ?? ''}`.toLowerCase().includes(lower) || fuzzyMatch(a.label, q)
    );
    return [...tools.map(toolItem('Tools')), ...matchingActions];
  }, [query, favorites, recent, navigate, setOpen, setShortcutsOpen]);

  React.useEffect(() => setActive(0), [query]);
  const activeIndex = Math.min(active, Math.max(0, items.length - 1));
  const activeItem = items[activeIndex];

  React.useEffect(() => {
    if (!activeItem) return;
    listRef.current
      ?.querySelector(`[data-id="${CSS.escape(activeItem.id)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeItem]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((activeIndex + 1) % Math.max(1, items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((activeIndex - 1 + items.length) % Math.max(1, items.length));
    } else if (e.key === 'Home' && items.length) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End' && items.length) {
      e.preventDefault();
      setActive(items.length - 1);
    } else if (e.key === 'Enter' && activeItem) {
      e.preventDefault();
      activeItem.run();
    }
  };

  const optionId = (item: PaletteItem): string => `palette-${item.id.replace(/[^a-z0-9-]/gi, '-')}`;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          onCloseAutoFocus={restoreFocus}
          className="fixed left-1/2 top-[12vh] z-50 flex max-h-[70vh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-card border border-border bg-card text-foreground shadow-lg"
        >
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Dialog.Description className="sr-only">
            Search tools and actions. Use the arrow keys to move and Enter to open.
          </Dialog.Description>
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-list"
              aria-autocomplete="list"
              aria-activedescendant={activeItem ? optionId(activeItem) : undefined}
              aria-label="Search tools and actions"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Search tools and actions…"
              className="h-12 w-full bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
            />
            <kbd className="hidden shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-block">
              Esc
            </kbd>
          </div>
          <div ref={listRef} id="palette-list" role="listbox" aria-label="Results" className="overflow-y-auto p-2">
            {items.length === 0 && (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">No tools or actions match “{query.trim()}”.</p>
            )}
            {items.map((item, i) => {
              const Icon = item.icon;
              const showGroup = i === 0 || items[i - 1]?.group !== item.group;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <div role="presentation" className="px-3 pb-1 pt-2 text-[11px] font-medium text-muted-foreground">
                      {item.group}
                    </div>
                  )}
                  <div
                    id={optionId(item)}
                    data-id={item.id}
                    role="option"
                    aria-selected={i === activeIndex}
                    onMouseMove={() => i !== activeIndex && setActive(i)}
                    onClick={() => item.run()}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-btn px-3 py-2 text-sm',
                      i === activeIndex ? 'bg-muted text-foreground' : 'text-foreground'
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground stroke-[1.75]" />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.hint && <span className="shrink-0 text-xs text-muted-foreground">{item.hint}</span>}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
          {showHints && (
            <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
              <span><kbd className="font-mono">↑↓</kbd> move</span>
              <span><kbd className="font-mono">Enter</kbd> open</span>
              <span className="ml-auto"><kbd className="font-mono">{shortcutLabel(['mod', 'K'])}</kbd> anywhere</span>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
