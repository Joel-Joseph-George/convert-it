import * as React from 'react';

const BUTTON =
  'inline-flex h-8 items-center justify-center rounded-btn border border-border bg-card px-2.5 text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40';

/** Page picker for the PDF tool pages: Previous, Next and "Page x of y". */
export function PageNav({
  page,
  count,
  onChange,
  marked,
}: {
  page: number;
  count: number;
  onChange: (page: number) => void;
  /** Pages to flag in the list, e.g. those with redactions (1-based). */
  marked?: ReadonlySet<number>;
}): React.ReactElement {
  return (
    <div role="group" aria-label="Page navigation" className="flex flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </button>
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span>Page</span>
        <select
          value={page}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-8 rounded-input border border-input bg-background px-1.5 text-xs text-foreground"
        >
          {Array.from({ length: count }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}
              {marked?.has(i + 1) ? ' •' : ''}
            </option>
          ))}
        </select>
        <span>of {count}</span>
      </label>
      <button type="button" className={BUTTON} disabled={page >= count} onClick={() => onChange(page + 1)}>
        Next
      </button>
    </div>
  );
}
