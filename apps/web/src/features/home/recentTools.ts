import { storedIdList } from './storedIds';

/** Tool ids the user opened recently, newest first. Kept only in this browser. */
const recent = storedIdList('convertit.recentTools', 6);

export function recordToolVisit(toolId: string): void {
  recent.write([toolId, ...recent.read().filter((id) => id !== toolId)]);
}

export const readRecentTools = recent.read;
export const clearRecentTools = recent.clear;
export const useRecentTools = recent.useIds;
