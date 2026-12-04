import type { ToolDefinition } from './types';

export type ToolSort = 'popular' | 'az' | 'recent';

export const TOOL_SORTS: readonly { id: ToolSort; label: string }[] = [
  { id: 'popular', label: 'Popular' },
  { id: 'az', label: 'A–Z' },
  { id: 'recent', label: 'Recently used' },
];

export function isToolSort(value: unknown): value is ToolSort {
  return TOOL_SORTS.some((s) => s.id === value);
}

/**
 * Popular: popular tools first, then registry order. Recently used: the tools
 * opened in this browser, newest first, then the rest as Popular.
 */
export function sortTools(tools: readonly ToolDefinition[], sort: ToolSort, recentIds: readonly string[] = []): ToolDefinition[] {
  const order = new Map(tools.map((t, i) => [t.id, i]));
  const popular = (a: ToolDefinition, b: ToolDefinition): number =>
    Number(Boolean(b.popular)) - Number(Boolean(a.popular)) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0);
  const list = [...tools];
  if (sort === 'az') return list.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === 'recent') {
    const rank = new Map(recentIds.map((id, i) => [id, i]));
    return list.sort((a, b) => {
      const ra = rank.get(a.id);
      const rb = rank.get(b.id);
      if (ra !== undefined || rb !== undefined) return (ra ?? Infinity) - (rb ?? Infinity);
      return popular(a, b);
    });
  }
  return list.sort(popular);
}
