import * as React from 'react';
import { Link } from '@tanstack/react-router';
import { TOOLS } from '@/features/registry/tools';
import { relatedTools } from '@/features/registry/categories';
import type { ToolDefinition } from '@/features/registry/types';
import { iconForTool } from '@/components/tool/toolIcons';

/** A few tools like this one, built from the registry. */
export const RelatedTools: React.FC<{ tool: ToolDefinition }> = ({ tool }) => {
  const related = relatedTools(tool, TOOLS);
  if (related.length === 0) return null;
  return (
    <section aria-labelledby="related-tools" className="mx-auto max-w-content space-y-3 border-t border-border pt-6 lg:max-w-6xl 2xl:max-w-7xl">
      <h2 id="related-tools" className="text-xs font-medium text-foreground">Related tools</h2>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {related.map((other) => {
          const Icon = iconForTool(other);
          return (
            <Link
              key={other.id}
              to="/tools/$toolId"
              params={{ toolId: other.id }}
              className="flex items-start gap-2.5 rounded-card border border-border bg-card p-3 transition-colors hover:bg-muted"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-btn bg-muted text-muted-foreground">
                <Icon className="h-3.5 w-3.5 stroke-[1.75]" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-medium text-foreground">{other.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">{other.description}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
};
