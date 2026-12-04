import { TOOLS } from '@/features/registry/tools';
import type { ToolDefinition } from '@/features/registry/types';
import { scoreTool } from '@/features/registry/search';

/** Letters of the query appear in order in the text ("cmprs pdf" → "Compress PDF"). */
export function fuzzyMatch(text: string, query: string): boolean {
  const t = text.toLowerCase();
  let i = 0;
  for (const ch of query.toLowerCase().replace(/\s+/g, '')) {
    i = t.indexOf(ch, i);
    if (i === -1) return false;
    i += 1;
  }
  return true;
}

/**
 * Tools for a query, best first. Favorites and recent tools get a boost; when
 * nothing matches word by word, a looser letters-in-order match on the name
 * catches typos and abbreviations.
 */
export function rankPaletteTools(
  query: string,
  favorites: readonly string[],
  recent: readonly string[],
  tools: readonly ToolDefinition[] = TOOLS
): ToolDefinition[] {
  const fav = new Set(favorites);
  const rec = new Set(recent);
  const scored = tools
    .map((tool) => {
      let score = scoreTool(tool, query);
      if (score === 0 && fuzzyMatch(tool.name, query)) score = 5;
      if (score > 0) score += (fav.has(tool.id) ? 15 : 0) + (rec.has(tool.id) ? 8 : 0);
      return { tool, score };
    })
    .filter((s) => s.score > 0);
  scored.sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));
  return scored.map((s) => s.tool);
}
