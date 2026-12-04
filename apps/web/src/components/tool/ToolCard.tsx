import * as React from 'react';
import { Link } from '@tanstack/react-router';
import { ToolDefinition } from '@/features/registry/types';
import { EngineBadge } from '@/components/shared/EngineBadge';
import { FavoriteButton } from '@/components/tool/FavoriteButton';
import { iconForTool } from '@/components/tool/toolIcons';
import { cn } from '@/lib/utils';

export interface ToolCardProps {
  tool: ToolDefinition;
  className?: string;
}

export const ToolCard: React.FC<ToolCardProps> = ({ tool, className }) => {
  const Icon = iconForTool(tool);
  const formatList = tool.outputs.map((o) => o.label).join(' • ');

  return (
    // The title link stretches over the whole card; the star sits above it, so
    // there is no button nested inside a link.
    <div
      className={cn(
        'group relative flex flex-col justify-between rounded-card border border-border bg-card p-4 transition-colors hover:border-primary/40',
        className
      )}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex h-8 w-8 items-center justify-center rounded-btn bg-primary/10 text-primary transition-transform group-hover:scale-105">
            <Icon className="h-4 w-4 stroke-[1.75]" />
          </div>
          <EngineBadge engine={tool.engine.kind} badge={tool.badge} serverFallback={tool.serverFallback?.extensions} />
        </div>

        <div>
          <h3 className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
            <Link
              to="/tools/$toolId"
              params={{ toolId: tool.id }}
              className="after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {tool.name}
            </Link>
          </h3>
          <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
            {tool.description}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 pt-2.5 border-t border-border">
        <span className="min-w-0 truncate rounded-chip bg-muted px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
          {formatList}
        </span>
        <FavoriteButton toolId={tool.id} toolName={tool.name} className="relative z-10 -my-1 -mr-1 shrink-0" />
      </div>
    </div>
  );
};
