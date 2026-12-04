import type { InstantTool } from './types';
import { GROUP_INSTANT_LOADERS } from './groups';

/**
 * One loader per instant tool, keyed by registry id. Each tool is its own small
 * module, loaded only when its page opens.
 *
 * To add an instant tool:
 * 1. Add its entry to `TOOLS` in `features/registry/tools.ts` with
 *    `engine: { kind: 'browser', id: 'instant' }` and an `instant` block.
 * 2. Write `src/tools/instant/<name>.ts` exporting an `InstantTool`.
 * 3. Add its loader here (a test checks every instant tool has one).
 */
export const INSTANT_TOOLS: Record<string, () => Promise<InstantTool>> = {
  'word-counter': async () => (await import('./wordCounter')).wordCounter,
  'case-converter': async () => (await import('./caseConverter')).caseConverter,
  ...GROUP_INSTANT_LOADERS,
};
