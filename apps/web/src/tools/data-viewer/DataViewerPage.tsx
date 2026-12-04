import * as React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, FileSpreadsheet, Search } from 'lucide-react';
import type { ToolDefinition } from '@/features/registry/types';
import { categoryLabel } from '@/features/registry/categories';
import { DropZone } from '@/components/tool/DropZone';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ErrorBanner, ToolPageHeader } from '@/tools/pdf-pages/ToolPageHeader';
import type { LoadedWorkbook } from './loadTable';
import { cellText, columnStats, filterIndices, formatNumber, sortIndices, type TableData } from './tableData';

/** Rows rendered at a time; "Show more" adds another page. */
export const PAGE_SIZE = 200;

type Sort = { column: number; direction: 'asc' | 'desc' } | null;

const EMPTY: TableData = { headers: [], rows: [] };
const count = new Intl.NumberFormat();

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

/** Open a CSV, TSV or Excel file and look through it: sort, filter and per-column stats. */
export default function DataViewerPage({ tool }: { tool: ToolDefinition }): React.ReactElement {
  const [file, setFile] = React.useState<File | null>(null);
  const [workbook, setWorkbook] = React.useState<LoadedWorkbook | null>(null);
  const [sheetName, setSheetName] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [sort, setSort] = React.useState<Sort>(null);
  const [shown, setShown] = React.useState(PAGE_SIZE);
  const deferredQuery = React.useDeferredValue(query);

  const open = React.useCallback(
    async (files: File[]) => {
      const next = files[0];
      if (!next) return;
      if (!tool.inputs.extensions.includes(extensionOf(next.name))) {
        setError(`${tool.name} opens ${tool.inputs.extensions.map((e) => `.${e}`).join(', ')} files.`);
        return;
      }
      if (next.size > tool.limits.maxFileSizeMB * 1024 * 1024) {
        setError(`"${next.name}" is larger than ${tool.limits.maxFileSizeMB} MB.`);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const { openWorkbook } = await import('./loadTable');
        const loaded = await openWorkbook(next);
        setFile(next);
        setWorkbook(loaded);
        setSheetName(loaded.sheetNames[0] ?? '');
        setQuery('');
        setSort(null);
        setShown(PAGE_SIZE);
      } catch (err) {
        setError(`"${next.name}" could not be read. ${err instanceof Error ? err.message : ''}`.trim());
      } finally {
        setLoading(false);
      }
    },
    [tool],
  );

  const table = React.useMemo(() => (workbook && sheetName ? workbook.sheet(sheetName) : EMPTY), [workbook, sheetName]);
  const filtered = React.useMemo(() => filterIndices(table.rows, deferredQuery), [table, deferredQuery]);
  const ordered = React.useMemo(
    () => (sort ? sortIndices(table.rows, filtered, sort.column, sort.direction) : filtered),
    [table, filtered, sort],
  );
  const stats = React.useMemo(() => columnStats(table, filtered), [table, filtered]);
  const visible = ordered.slice(0, shown);

  React.useEffect(() => setShown(PAGE_SIZE), [deferredQuery, sort, sheetName]);

  const toggleSort = (column: number): void =>
    setSort((s) =>
      s?.column !== column ? { column, direction: 'asc' } : s.direction === 'asc' ? { column, direction: 'desc' } : null,
    );

  const status = !workbook
    ? ''
    : `Showing ${count.format(visible.length)} of ${count.format(ordered.length)} rows${
        ordered.length !== table.rows.length ? ` (filtered from ${count.format(table.rows.length)})` : ''
      }${sort ? `, sorted by ${table.headers[sort.column]} ${sort.direction === 'asc' ? 'ascending' : 'descending'}` : ''}.`;

  return (
    <div className="mx-auto max-w-content space-y-6 lg:max-w-6xl 2xl:max-w-7xl">
      <ToolPageHeader
        toolId={tool.id}
        title={tool.name}
        description={tool.description}
        category={tool.category}
        categoryLabel={categoryLabel(tool.category)}
      />

      <DropZone
        onFilesAdded={(files) => void open(files)}
        acceptedExtensions={tool.inputs.extensions}
        maxFileSizeMB={tool.limits.maxFileSizeMB}
        multiple={false}
        compact={!!workbook}
        categoryName="a spreadsheet"
      />

      {loading && (
        <p role="status" className="text-xs text-muted-foreground">
          Reading the file…
        </p>
      )}
      {error && <ErrorBanner message={error} />}

      {workbook && file && (
        <section aria-label="Table" className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="mr-auto flex min-w-0 items-center gap-2 text-sm">
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-primary stroke-[1.75]" aria-hidden="true" />
              <span className="truncate font-medium text-foreground">{file.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {count.format(table.rows.length)} rows · {table.headers.length} columns
              </span>
            </div>
            {workbook.sheetNames.length > 1 && (
              <div className="space-y-1">
                <label htmlFor="viewer-sheet" className="block text-xs font-medium text-muted-foreground">
                  Sheet
                </label>
                <select
                  id="viewer-sheet"
                  value={sheetName}
                  onChange={(e) => setSheetName(e.target.value)}
                  className="h-9 rounded-btn border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {workbook.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="w-full space-y-1 sm:w-64">
              <label htmlFor="viewer-filter" className="block text-xs font-medium text-muted-foreground">
                Filter rows
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input
                  id="viewer-filter"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Text in any column"
                  className="h-9 w-full rounded-btn border border-border bg-card pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>
          </div>

          <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
            {status}
          </p>

          {table.headers.length === 0 ? (
            <p className="rounded-card border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">This sheet is empty.</p>
          ) : (
            <div className="max-h-[36rem] overflow-auto rounded-card border border-border bg-card" tabIndex={0} aria-label={`${sheetName} rows`}>
              <table className="w-full border-collapse text-left text-xs">
                <caption className="sr-only">
                  {sheetName} of {file.name}. Column headers are buttons that sort the rows.
                </caption>
                <thead className="sticky top-0 z-10 bg-muted">
                  <tr>
                    <th scope="col" className="px-3 py-1.5 text-right font-medium text-muted-foreground">
                      <span className="sr-only">Row</span>#
                    </th>
                    {table.headers.map((h, col) => {
                      const active = sort?.column === col;
                      const Icon = !active ? ArrowUpDown : sort.direction === 'asc' ? ArrowUp : ArrowDown;
                      return (
                        <th
                          key={col}
                          scope="col"
                          aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                          className="whitespace-nowrap px-1 py-1 font-medium text-foreground"
                        >
                          <button
                            type="button"
                            onClick={() => toggleSort(col)}
                            className="inline-flex items-center gap-1 rounded px-2 py-0.5 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {h}
                            <Icon className={cn('h-3 w-3', active ? 'text-foreground' : 'text-muted-foreground')} aria-hidden="true" />
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((i) => (
                    <tr key={i} className="border-t border-border">
                      <th scope="row" className="px-3 py-1.5 text-right font-mono font-normal tabular-nums text-muted-foreground">
                        {i + 1}
                      </th>
                      {(table.rows[i] ?? []).map((cell, j) => (
                        <td key={j} className="max-w-xs truncate whitespace-nowrap px-3 py-1.5 font-mono text-foreground" title={cellText(cell)}>
                          {cellText(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {visible.length === 0 && <p className="px-4 py-6 text-center text-xs text-muted-foreground">No rows match the filter.</p>}
            </div>
          )}

          {ordered.length > visible.length && (
            <div className="flex justify-center">
              <Button variant="secondary" size="sm" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                Show {count.format(Math.min(PAGE_SIZE, ordered.length - visible.length))} more rows
              </Button>
            </div>
          )}
        </section>
      )}

      {workbook && table.headers.length > 0 && (
        <section aria-labelledby="viewer-stats" className="space-y-2">
          <h2 id="viewer-stats" className="text-sm font-medium text-foreground">
            Column stats{ordered.length !== table.rows.length ? ' (filtered rows)' : ''}
          </h2>
          <div className="overflow-auto rounded-card border border-border bg-card" tabIndex={0} aria-label="Column stats table">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-muted">
                <tr>
                  {['Column', 'Count', 'Empty', 'Unique', 'Min', 'Max', 'Mean'].map((h) => (
                    <th key={h} scope="col" className={cn('px-3 py-1.5 font-medium text-foreground', h !== 'Column' && 'text-right')}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stats.map((s, i) => (
                  <tr key={i} className="border-t border-border">
                    <th scope="row" className="max-w-xs truncate px-3 py-1.5 font-medium text-foreground">
                      {s.name}
                    </th>
                    {[
                      count.format(s.count),
                      count.format(s.empty),
                      count.format(s.unique),
                      s.numeric ? formatNumber(s.numeric.min) : '–',
                      s.numeric ? formatNumber(s.numeric.max) : '–',
                      s.numeric ? formatNumber(s.numeric.mean) : '–',
                    ].map((v, j) => (
                      <td key={j} className="px-3 py-1.5 text-right font-mono tabular-nums text-foreground">
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
