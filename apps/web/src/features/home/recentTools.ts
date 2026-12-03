import * as React from 'react';

/** Tool ids the user opened recently, newest first. Kept only in this browser. */
const KEY = 'convertit.recentTools';
const MAX = 6;
const EVENT = 'convertit:recent-tools';

function read(): string[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function write(ids: string[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // Private mode or storage full: recent tools are a convenience, so skip.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function recordToolVisit(toolId: string): void {
  write([toolId, ...read().filter((id) => id !== toolId)].slice(0, MAX));
}

export function clearRecentTools(): void {
  write([]);
}

/** Recent tool ids, updated when a tool is opened in this tab or another one. */
export function useRecentTools(): string[] {
  const [ids, setIds] = React.useState<string[]>(read);
  React.useEffect(() => {
    const update = (): void => setIds(read());
    window.addEventListener(EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return ids;
}
