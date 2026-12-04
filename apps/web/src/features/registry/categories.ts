import type { Category, ToolDefinition } from './types';
import { KIND_BY_EXT, type FileKind } from './fileKinds';

export interface CategoryInfo {
  id: Category;
  label: string;
  /** A few things you can do there, for the home page tiles. */
  examples: string;
}

/** The eight categories, in display order. */
export const CATEGORIES: readonly CategoryInfo[] = [
  { id: 'pdf', label: 'PDF', examples: 'Edit, compress, sign, protect, OCR' },
  { id: 'image', label: 'Images', examples: 'Convert, resize, remove background' },
  { id: 'media', label: 'Video & Audio', examples: 'Convert, GIF, extract audio' },
  { id: 'documents', label: 'Documents', examples: 'Word, Excel, PowerPoint and PDF' },
  { id: 'data', label: 'Data', examples: 'CSV, Excel and JSON' },
  { id: 'text', label: 'Text', examples: 'Count, change case, Markdown and HTML' },
  { id: 'files', label: 'Files & Security', examples: 'ZIP, checksums' },
  { id: 'utilities', label: 'Utilities', examples: 'QR codes, Base64' },
];

/** Old category ids still found in links and bookmarks. */
const LEGACY_CATEGORIES: Readonly<Record<string, Category>> = {
  audio: 'media',
  video: 'media',
  archives: 'files',
};

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));

/** A category id from a URL: a known one, an old one mapped to its new home, or 'all'. */
export function normalizeCategory(id: string | undefined): Category | 'all' {
  if (!id) return 'all';
  if (BY_ID.has(id as Category)) return id as Category;
  return LEGACY_CATEGORIES[id] ?? 'all';
}

export function categoryLabel(id: Category): string {
  return BY_ID.get(id)?.label ?? id;
}

/** Every category the tool is listed under, main one first. */
export function toolCategories(tool: ToolDefinition): Category[] {
  return [tool.category, ...(tool.alsoIn ?? [])];
}

export function inCategory(tool: ToolDefinition, category: string): boolean {
  if (category === 'all') return true;
  return tool.category === category || Boolean(tool.alsoIn?.includes(category as Category));
}

/** Categories that have at least one tool, so empty ones stay hidden until tools land. */
export function categoriesWithTools(tools: readonly ToolDefinition[]): CategoryInfo[] {
  return CATEGORIES.filter((c) => tools.some((t) => inCategory(t, c.id)));
}

export type InputKind = Exclude<FileKind, 'mixed' | 'other'>;

/** The "Works with" filter: what kind of file the tool opens. */
export const INPUT_KINDS: readonly { id: InputKind; label: string }[] = [
  { id: 'pdf', label: 'PDF' },
  { id: 'image', label: 'Image' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: 'document', label: 'Word & PowerPoint' },
  { id: 'spreadsheet', label: 'Excel & CSV' },
  { id: 'data', label: 'JSON' },
  { id: 'text', label: 'Text' },
];

const KIND_IDS = new Set<string>(INPUT_KINDS.map((k) => k.id));

export function inputKinds(tool: ToolDefinition): Set<InputKind> {
  const kinds = new Set<InputKind>();
  for (const ext of tool.inputs.extensions) {
    const kind = KIND_BY_EXT[ext.replace(/^\./, '').toLowerCase()];
    if (kind && KIND_IDS.has(kind)) kinds.add(kind as InputKind);
  }
  // Instant tools take typed or pasted text as well as files.
  if (tool.instant) kinds.add('text');
  return kinds;
}

export function worksWith(tool: ToolDefinition, kind: string): boolean {
  return kind === 'all' || inputKinds(tool).has(kind as InputKind);
}

/** Input kinds that at least one of these tools opens, so the filter offers no dead ends. */
export function inputKindsIn(tools: readonly ToolDefinition[]): (typeof INPUT_KINDS)[number][] {
  return INPUT_KINDS.filter((k) => tools.some((t) => inputKinds(t).has(k.id)));
}

/**
 * Tools to suggest at the bottom of a tool page: same categories first, then
 * tools that open the same kind of file. Popular tools break ties.
 */
export function relatedTools(
  tool: ToolDefinition,
  tools: readonly ToolDefinition[],
  limit = 4
): ToolDefinition[] {
  const cats = new Set(toolCategories(tool));
  const kinds = inputKinds(tool);
  const scored = tools
    .filter((other) => other.id !== tool.id)
    .map((other) => {
      let score = 0;
      if (other.category === tool.category) score += 3;
      if (toolCategories(other).some((c) => cats.has(c))) score += 2;
      let shared = 0;
      for (const k of inputKinds(other)) if (kinds.has(k)) shared += 1;
      score += Math.min(shared, 2);
      if (other.popular) score += 0.5;
      return { other, score };
    })
    .filter((s) => s.score >= 2);
  scored.sort((a, b) => b.score - a.score || a.other.name.localeCompare(b.other.name));
  return scored.slice(0, limit).map((s) => s.other);
}
