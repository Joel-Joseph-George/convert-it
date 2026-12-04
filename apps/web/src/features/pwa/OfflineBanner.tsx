import * as React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnline } from './useOnline';

/** Shown while the device is offline: what still works and what doesn't. */
export function OfflineBanner(): React.ReactElement | null {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="border-b border-border bg-muted/60 text-xs text-muted-foreground">
      <div className="mx-auto flex max-w-shell items-center gap-2 px-4 py-2 sm:px-6 lg:px-8 2xl:px-12">
        <WifiOff className="h-3.5 w-3.5 shrink-0" />
        <span>
          You're offline. Tools that run in your browser keep working if you've opened them before. Chat with PDF
          and the YouTube downloader need a connection.
        </span>
      </div>
    </div>
  );
}
