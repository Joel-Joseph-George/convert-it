import { clearFavoriteTools } from '@/features/home/favoriteTools';
import { clearRecentTools } from '@/features/home/recentTools';

/**
 * Forget what this browser keeps about the user's activity: favorite and
 * recent tools, conversion history (with any kept input files) and Chat with
 * PDF's search indexes. Saved presets, the theme and the access code stay.
 */
export async function clearStoredData(): Promise<void> {
  clearFavoriteTools();
  clearRecentTools();
  const [{ clearHistory }, { clearIndexes }] = await Promise.all([
    import('@/features/workflows/library'),
    import('@/tools/chat-pdf/store'),
  ]);
  await Promise.allSettled([clearHistory(), clearIndexes()]);
}

export const CLEAR_STORED_DATA_CONFIRM =
  'Clear stored data? This removes your favorite and recent tools, conversion history and Chat with PDF search indexes from this browser. Saved presets stay. This cannot be undone.';
