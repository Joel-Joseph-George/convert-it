import type { ToolDefinition } from '../types';

/**
 * Registry entries for this group of tools (see groups/index.ts). Only import
 * types here: vite.config.ts reads the registry at build time.
 */
export const TOOLS: ToolDefinition[] = [];

/** Browser engine ids these tools use (engines/groups/dataText.ts loads them). */
export const ENGINE_IDS: string[] = [];
