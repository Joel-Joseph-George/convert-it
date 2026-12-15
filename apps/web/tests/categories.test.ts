import { describe, it, expect } from 'vitest';
import { TOOLS, getToolById } from '@/features/registry/tools';
import { validateRegistry } from '@/features/registry/validate';
import {
  CATEGORIES,
  categoriesWithTools,
  inCategory,
  inputKinds,
  inputKindsIn,
  normalizeCategory,
  relatedTools,
  worksWith,
} from '@/features/registry/categories';
import { sortTools } from '@/features/registry/sortTools';

const tool = (id: string) => {
  const found = getToolById(id);
  if (!found) throw new Error(`no tool ${id}`);
  return found;
};

describe('categories', () => {
  it('has the eight categories in order', () => {
    expect(CATEGORIES.map((c) => c.id)).toEqual(['pdf', 'image', 'media', 'documents', 'data', 'text', 'files', 'utilities']);
  });

  it('keeps the registry valid, alsoIn included', () => {
    expect(validateRegistry()).toEqual([]);
  });

  it('rejects alsoIn that repeats the main category', () => {
    const broken = { ...tool('pdf-to-word'), alsoIn: ['documents' as const] };
    expect(validateRegistry([broken]).some((e) => e.field === 'alsoIn')).toBe(true);
  });

  it('maps old category links to their new home', () => {
    expect(normalizeCategory('audio')).toBe('media');
    expect(normalizeCategory('video')).toBe('media');
    expect(normalizeCategory('pdf')).toBe('pdf');
    expect(normalizeCategory('nope')).toBe('all');
    expect(normalizeCategory(undefined)).toBe('all');
  });

  it('lists a tool under every category it belongs to', () => {
    expect(inCategory(tool('pdf-to-word'), 'documents')).toBe(true);
    expect(inCategory(tool('pdf-to-word'), 'pdf')).toBe(true);
    expect(inCategory(tool('pdf-to-word'), 'image')).toBe(false);
    expect(inCategory(tool('pdf-to-word'), 'all')).toBe(true);
  });

  it('hides categories that have no tools yet', () => {
    const shown = categoriesWithTools(TOOLS).map((c) => c.id);
    expect(shown).toContain('media');
    for (const c of shown) expect(TOOLS.some((t) => inCategory(t, c))).toBe(true);
  });

  it('works out which files a tool opens', () => {
    // WebM can be sound only or a video: Audio Converter takes the sound from either.
    expect([...inputKinds(tool('audio-convert'))]).toEqual(['audio', 'video']);
    expect(worksWith(tool('word-to-pdf'), 'document')).toBe(true);
    expect(worksWith(tool('word-to-pdf'), 'image')).toBe(false);
    expect(worksWith(tool('word-counter'), 'text')).toBe(true);
    expect(inputKindsIn([tool('compress-pdf')]).map((k) => k.id)).toEqual(['pdf']);
  });

  it('suggests related tools from the same area, never the tool itself', () => {
    const related = relatedTools(tool('compress-pdf'), TOOLS);
    expect(related.length).toBeGreaterThan(0);
    expect(related.length).toBeLessThanOrEqual(4);
    expect(related.map((t) => t.id)).not.toContain('compress-pdf');
    expect(related.every((t) => inCategory(t, 'pdf'))).toBe(true);
  });
});

describe('sortTools', () => {
  const list = [tool('csv-to-json'), tool('compress-pdf'), tool('audio-convert')];

  it('sorts A–Z', () => {
    expect(sortTools(list, 'az').map((t) => t.name)).toEqual(['Audio Converter', 'Compress PDF', 'CSV to JSON']);
  });

  it('puts popular tools first', () => {
    const sorted = sortTools(list, 'popular');
    expect(sorted.at(-1)?.id).toBe('csv-to-json');
  });

  it('puts recently used tools first, newest first', () => {
    expect(sortTools(list, 'recent', ['csv-to-json']).map((t) => t.id)[0]).toBe('csv-to-json');
  });
});
