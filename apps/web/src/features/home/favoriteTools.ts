import { storedIdList } from './storedIds';

/** Starred tool ids, newest first. Kept only in this browser. */
const favorites = storedIdList('convertit.favoriteTools', 50);

export function toggleFavorite(toolId: string): boolean {
  const ids = favorites.read();
  const starred = !ids.includes(toolId);
  favorites.write(starred ? [toolId, ...ids] : ids.filter((id) => id !== toolId));
  return starred;
}

export const readFavoriteTools = favorites.read;
export const clearFavoriteTools = favorites.clear;
export const useFavoriteTools = favorites.useIds;
