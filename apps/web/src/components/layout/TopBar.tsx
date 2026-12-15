import * as React from 'react';
import { Link, useRouterState } from '@tanstack/react-router';
import { ArrowLeftRight, LayoutGrid, ScanLine, Search } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';
import { InstallButton } from '@/features/pwa/InstallButton';
import { useCommandStore } from '@/features/command/commandStore';
import { shortcutLabel, useShortcutHints } from '@/features/command/shortcuts';
import { useFinePointer } from '@/lib/device';

export const TopBar: React.FC = () => {
  const routerState = useRouterState();
  const showHints = useShortcutHints();
  const currentPath = routerState.location.pathname;
  const isToolsActive = currentPath.startsWith('/tools') && currentPath !== '/tools/scan-to-pdf';
  const openPalette = useCommandStore((s) => s.setPaletteOpen);
  // Phones and tablets: the camera scanner is one tap away, so people find it.
  const touchOnly = !useFinePointer();
  const isScanActive = currentPath === '/tools/scan-to-pdf';

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-14 items-center justify-between max-w-shell px-4 sm:px-6 lg:px-8 2xl:px-12">
        {/* Brand Wordmark */}
        <Link
          to="/"
          className="flex items-center gap-2 text-base font-semibold transition-opacity hover:opacity-90"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-btn bg-primary/10 text-primary">
            <ArrowLeftRight className="h-4 w-4 stroke-[2]" />
          </div>
          <span>
            <span className="text-foreground">Convert</span>
            <span className="text-primary">It</span>
          </span>
        </Link>

        {/* Right Actions: All tools, Scan (touch devices), Search, Install (when available), Theme Toggle */}
        <div className="flex items-center gap-1 sm:gap-2">
          <Link
            to="/tools"
            className={`flex items-center gap-1.5 rounded-btn px-3 py-1.5 text-xs font-medium transition-colors ${
              isToolsActive
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden="true" />
            {/* Under 360 px the Scan button needs the room: icon only, the name kept for screen readers. */}
            <span className={touchOnly ? 'whitespace-nowrap max-[359px]:sr-only' : 'whitespace-nowrap'}>All tools</span>
          </Link>

          {touchOnly && (
            <Link
              to="/tools/$toolId"
              params={{ toolId: 'scan-to-pdf' }}
              aria-label="Scan a document"
              title="Scan a document with the camera"
              className={`flex h-8 items-center gap-1.5 rounded-btn px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                isScanActive ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <ScanLine className="h-4 w-4 stroke-[1.75]" aria-hidden="true" />
              <span className="max-[359px]:sr-only">Scan</span>
            </Link>
          )}

          <button
            type="button"
            onClick={() => openPalette(true)}
            aria-label={showHints ? `Search tools and actions, ${shortcutLabel(['mod', 'K'])}` : 'Search tools and actions'}
            aria-keyshortcuts="Meta+K Control+K"
            className="flex h-8 items-center gap-2 rounded-btn px-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Search className="h-4 w-4 stroke-[1.75]" />
            {showHints && (
              <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] sm:inline-block">
                {shortcutLabel(['mod', 'K'])}
              </kbd>
            )}
          </button>

          <InstallButton />

          <ThemeToggle />
        </div>
      </div>
    </header>
  );
};
