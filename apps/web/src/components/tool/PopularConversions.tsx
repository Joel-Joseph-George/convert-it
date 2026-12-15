import * as React from 'react';
import { Link } from '@tanstack/react-router';
import { FORMAT_PAIRS, pairTitle } from '@/features/seo/formatPairs';

/** Links to every format page ("PNG to WebP"), collapsed so the tool grid stays first. */
export function PopularConversions(): React.ReactElement {
  return (
    <details className="group rounded-card border border-border bg-card p-4">
      <summary className="cursor-pointer text-sm font-medium text-foreground marker:text-muted-foreground">
        Popular conversions
      </summary>
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {FORMAT_PAIRS.map((pair) => (
          <li key={pair.slug}>
            <Link
              to="/convert/$pair"
              params={{ pair: pair.slug }}
              className="inline-block rounded-btn border border-border px-2.5 py-1 text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {pairTitle(pair)}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
