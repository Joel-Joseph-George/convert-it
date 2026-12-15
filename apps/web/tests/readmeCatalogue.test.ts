import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { TOOLS } from '@/features/registry/tools';

/**
 * The README's tool catalogue is written by hand. These checks keep it in step
 * with the registry, and keep tool counts out of it (they go stale with every new tool).
 */
const readme = readFileSync(path.resolve(process.cwd(), '../../README.md'), 'utf8');
const start = readme.indexOf('## 🛠️ Supported Tools Catalogue');
const end = readme.indexOf('\n## ', start + 1);
const catalogue = readme.slice(start, end);
// Rows of the per-category tables, whose header starts "| Tool |" (other tables in the section are skipped).
const rows: string[] = [];
let inToolTable = false;
for (const line of catalogue.split('\n')) {
  if (!line.startsWith('|')) inToolTable = false;
  else if (line.startsWith('| Tool |')) inToolTable = true;
  else if (inToolTable && !line.startsWith('|---')) {
    // "YouTube Downloader (`/tools/youtube`)" → "youtube downloader"
    rows.push((line.split('|')[1] ?? '').replace(/\s*\(`[^`]*`\)/, '').trim().toLowerCase());
  }
}

describe('README tool catalogue', () => {
  it('has a section to check', () => {
    expect(start).toBeGreaterThan(-1);
    expect(rows.length).toBeGreaterThan(0);
  });

  it('lists every tool in the registry by name', () => {
    const missing = TOOLS.filter((t) => !rows.includes(t.name.toLowerCase())).map((t) => `${t.id} ("${t.name}")`);
    expect(missing, `Add these tools to the README catalogue: ${missing.join(', ')}`).toEqual([]);
  });

  it('lists no tool the registry no longer has', () => {
    const names = new Set(TOOLS.map((t) => t.name.toLowerCase()));
    expect(rows.filter((r) => !names.has(r))).toEqual([]);
  });

  it('states no tool counts, which go out of date', () => {
    expect(readme).not.toMatch(/\b\d{2,3} (free )?(file )?tools\b/i);
    expect(readme).not.toMatch(/\b\d{2,3} of the \d{2,3}\b/);
    expect(readme).not.toMatch(/· \d+ tools/);
    expect(catalogue).not.toMatch(/^### .+\(\d+\)$/m);
    expect(catalogue).not.toMatch(/<summary><b>[^<]*\(\d+\)<\/b><\/summary>/);
  });
});
