import * as React from 'react';
import { EngineKind } from '@/features/registry/types';
import { cn } from '@/lib/utils';
import { useOnline } from '@/features/pwa/useOnline';

export interface EngineBadgeProps {
  engine: EngineKind;
  badge?: 'best-effort';
  /** Old formats a browser tool sends to the server (e.g. .doc, .ppt). */
  serverFallback?: string[];
  className?: string;
}

const ENGINE_LABELS: Record<EngineKind, string> = {
  browser: 'Runs in your browser',
  server: 'Uses our server',
};

export const EngineBadge: React.FC<EngineBadgeProps> = ({
  engine,
  badge,
  serverFallback,
  className,
}) => {
  const isBrowser = engine === 'browser';
  const online = useOnline();
  const fallbackNote =
    isBrowser && serverFallback?.length
      ? `Old ${serverFallback.map((ext) => `.${ext}`).join(' and ')} files use our server.`
      : undefined;

  return (
    <div className={cn('inline-flex items-center gap-1.5', className)}>
      <span
        title={fallbackNote}
        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground"
      >
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full',
            isBrowser ? 'bg-success' : 'bg-muted-foreground'
          )}
        />
        <span>{!isBrowser && !online ? 'Needs a connection' : ENGINE_LABELS[engine]}</span>
        {fallbackNote && <span className="sr-only">{fallbackNote}</span>}
      </span>

      {badge === 'best-effort' && (
        <span className="rounded-chip border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
          Best effort
        </span>
      )}
    </div>
  );
};
