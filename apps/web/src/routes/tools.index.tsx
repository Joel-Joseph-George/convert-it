import * as React from 'react';
import { PopularConversions } from '@/components/tool/PopularConversions';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { ShieldCheck } from 'lucide-react';
import { TOOLS } from '@/features/registry/tools';
import { searchTools } from '@/features/registry/search';
import { inCategory, inputKindsIn, normalizeCategory, worksWith } from '@/features/registry/categories';
import { TOOL_SORTS, isToolSort, sortTools, type ToolSort } from '@/features/registry/sortTools';
import { useRecentTools } from '@/features/home/recentTools';
import { ToolSearch } from '@/components/tool/ToolSearch';
import { CategoryChips } from '@/components/tool/CategoryChips';
import { ToolGrid } from '@/components/tool/ToolGrid';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { allToolsTitle } from '@/features/seo/toolPages';

interface ToolsSearchParams {
  q?: string;
  category?: string;
  /** "Works with" filter: the kind of file the tool opens. */
  input?: string;
  sort?: ToolSort;
}

export const Route = createFileRoute('/tools/')({
  validateSearch: (search: Record<string, unknown>): ToolsSearchParams => {
    return {
      q: typeof search.q === 'string' ? search.q : undefined,
      category: typeof search.category === 'string' ? search.category : undefined,
      input: typeof search.input === 'string' ? search.input : undefined,
      sort: isToolSort(search.sort) ? search.sort : undefined,
    };
  },
  component: ToolsPage,
});

function ToolsPage(): React.ReactElement {
  useDocumentTitle(allToolsTitle(TOOLS.length));
  const search = Route.useSearch();
  const q = search.q ?? '';
  // Old links (?category=audio) land on the category that took them over.
  const category = normalizeCategory(search.category);
  const input = search.input ?? 'all';
  const navigate = useNavigate({ from: Route.fullPath });
  const recentIds = useRecentTools();

  // Only offer file kinds that some tool in this category opens.
  const inputChoices = React.useMemo(() => inputKindsIn(TOOLS.filter((t) => inCategory(t, category))), [category]);
  const activeInput = inputChoices.some((k) => k.id === input) ? input : 'all';
  // A search is ordered by relevance until a sort is picked.
  const sort: ToolSort | undefined = search.sort ?? (q.trim() ? undefined : 'popular');

  const filteredTools = React.useMemo(() => {
    const found = searchTools(TOOLS, q, category).filter((t) => worksWith(t, activeInput));
    return sort ? sortTools(found, sort, recentIds) : found;
  }, [q, category, activeInput, sort, recentIds]);

  const handleQueryChange = (newQ: string): void => {
    navigate({
      search: (prev) => ({ ...prev, q: newQ }),
      replace: true,
    });
  };

  const handleCategoryChange = (newCategory: string): void => {
    navigate({
      search: (prev) => ({ ...prev, category: newCategory }),
      replace: true,
    });
  };

  const handleInputChange = (newInput: string): void => {
    navigate({
      search: (prev) => ({ ...prev, input: newInput === 'all' ? undefined : newInput }),
      replace: true,
    });
  };

  const handleSortChange = (newSort: string): void => {
    navigate({
      search: (prev) => ({ ...prev, sort: isToolSort(newSort) ? newSort : undefined }),
      replace: true,
    });
  };

  const handleClearFilters = (): void => {
    navigate({
      search: () => ({ q: '', category: 'all' }),
      replace: true,
    });
  };

  return (
    <div className="mx-auto space-y-8">
      {/* Header */}
      <div className="space-y-1">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="h-1.5 w-1.5 rounded-full bg-success" />
          <span>{TOOLS.length} tools • Free, no sign-up</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl text-foreground">
          All tools
        </h1>
        <p className="text-sm text-muted-foreground">
          Search or browse. Everything is free and ad-free.
        </p>
      </div>

      {/* Search Input */}
      <ToolSearch query={q} onChange={handleQueryChange} />

      {/* Category Chips */}
      <CategoryChips
        selectedCategory={category}
        onSelectCategory={handleCategoryChange}
      />

      {/* Tools Grid */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span aria-live="polite">
            Showing {filteredTools.length}{' '}
            {filteredTools.length === 1 ? 'tool' : 'tools'}
          </span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <label className="flex items-center gap-1.5 whitespace-nowrap">
              <span>Works with</span>
              <select
                value={activeInput}
                onChange={(e) => handleInputChange(e.target.value)}
                className="h-7 rounded-btn border border-border bg-card px-2 text-xs text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="all">Any file</option>
                {inputChoices.map((k) => (
                  <option key={k.id} value={k.id}>{k.label}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 whitespace-nowrap">
              <span>Sort</span>
              <select
                value={sort ?? 'relevance'}
                onChange={(e) => handleSortChange(e.target.value)}
                className="h-7 rounded-btn border border-border bg-card px-2 text-xs text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {!sort && <option value="relevance">Best match</option>}
                {TOOL_SORTS.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <ToolGrid tools={filteredTools} onClearFilters={handleClearFilters} />
      </div>

      <PopularConversions />

      {/* Privacy First Guarantee Note */}
      <div className="flex items-center gap-3 rounded-card border border-border bg-card p-4 text-xs">
        <ShieldCheck className="h-5 w-5 text-primary shrink-0 stroke-[1.75]" />
        <div className="space-y-0.5">
          <div className="font-medium text-foreground">
            {TOOLS.filter((t) => t.engine.kind === 'browser').length} of {TOOLS.length} tools never upload your file
          </div>
          <p className="text-muted-foreground">
            Tools marked "Runs in your browser" do all the work on your device. Your files never reach a server.
          </p>
        </div>
      </div>
    </div>
  );
}
