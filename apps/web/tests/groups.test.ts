import { describe, it, expect } from 'vitest';
import { TOOLS, KNOWN_ENGINE_IDS } from '@/features/registry/tools';
import { GROUP_TOOLS, GROUP_ENGINE_IDS } from '@/features/registry/groups';
import { GROUP_ENGINE_LOADERS } from '@/features/engines/groups';
import { INSTANT_TOOLS } from '@/tools/instant';
import { GROUP_PAGES } from '@/tools/pages';
import { GROUP_ICONS } from '@/components/tool/icons';
import { validateRegistry } from '@/features/registry/validate';

describe('grouped tools', () => {
  it('are part of the registry and keep it valid', () => {
    for (const tool of GROUP_TOOLS) expect(TOOLS).toContain(tool);
    expect(validateRegistry()).toEqual([]);
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length);
  });

  it('have a loader for every engine they declare', () => {
    for (const id of GROUP_ENGINE_IDS) {
      expect(KNOWN_ENGINE_IDS.has(id)).toBe(true);
      expect(GROUP_ENGINE_LOADERS[id], `engine ${id}`).toBeTypeOf('function');
    }
  });

  it('each run somewhere: a custom page, a simple-tool loader or a browser engine', () => {
    for (const tool of GROUP_TOOLS) {
      if (tool.customPage) expect(GROUP_PAGES[tool.id], `page for ${tool.id}`).toBeDefined();
      else if (tool.instant) expect(INSTANT_TOOLS[tool.id], `loader for ${tool.id}`).toBeTypeOf('function');
      else expect(GROUP_ENGINE_LOADERS[tool.engine.id], `engine for ${tool.id}`).toBeTypeOf('function');
    }
    for (const id of Object.keys(GROUP_PAGES)) expect(GROUP_TOOLS.find((t) => t.id === id)?.customPage).toBe(true);
  });

  it('have their own icon', () => {
    for (const tool of GROUP_TOOLS) expect(GROUP_ICONS[tool.id], `icon for ${tool.id}`).toBeDefined();
  });
});
