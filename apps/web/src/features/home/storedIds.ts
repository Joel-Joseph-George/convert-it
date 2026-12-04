import * as React from 'react';

/**
 * A short list of tool ids kept in localStorage, newest first. Used for recent
 * and favorite tools. Never sent anywhere.
 */
export interface StoredIdList {
  read: () => string[];
  write: (ids: string[]) => void;
  clear: () => void;
  /** The ids, updated when the list changes in this tab or another one. */
  useIds: () => string[];
}

export function storedIdList(key: string, max: number): StoredIdList {
  const event = `convertit:${key}`;

  const read = (): string[] => {
    try {
      const raw = window.localStorage.getItem(key);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string').slice(0, max)
        : [];
    } catch {
      return [];
    }
  };

  const write = (ids: string[]): void => {
    try {
      window.localStorage.setItem(key, JSON.stringify(ids.slice(0, max)));
    } catch {
      // Private mode or storage full: these lists are a convenience, so skip.
    }
    window.dispatchEvent(new Event(event));
  };

  const useIds = (): string[] => {
    const [ids, setIds] = React.useState<string[]>(read);
    React.useEffect(() => {
      const update = (): void => setIds(read());
      const onStorage = (e: StorageEvent): void => {
        if (e.key === null || e.key === key) update();
      };
      window.addEventListener(event, update);
      window.addEventListener('storage', onStorage);
      return () => {
        window.removeEventListener(event, update);
        window.removeEventListener('storage', onStorage);
      };
    }, []);
    return ids;
  };

  return { read, write, clear: () => write([]), useIds };
}
