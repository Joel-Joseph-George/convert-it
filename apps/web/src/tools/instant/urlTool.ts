import type { InstantOutput, InstantTool } from './types';

export type UrlMode = 'encode' | 'decode';
export type UrlScope = 'component' | 'url';

/** decodeURIComponent that also turns + into a space (form encoding) when asked, with a readable error. */
export function decodeText(text: string, plusAsSpace: boolean): string {
  const prepared = plusAsSpace ? text.replace(/\+/g, ' ') : text;
  try {
    return decodeURIComponent(prepared);
  } catch {
    throw new Error('This text has a broken % escape (a % must be followed by two hex digits that form valid UTF-8).');
  }
}

/** Encode a component (every reserved character) or a whole URL (keeps :/?#&= and the like). */
export function encodeText(text: string, scope: UrlScope): string {
  return scope === 'url' ? encodeURI(text) : encodeURIComponent(text);
}

export interface QueryRow {
  key: string;
  value: string;
}

/** The query string of a URL, or of text that is itself a query string ("a=1&b=2" or "?a=1"). */
export function queryOf(text: string): { url?: URL; rows: QueryRow[] } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  let url: URL | undefined;
  let search: string;
  try {
    url = new URL(trimmed);
    search = url.search;
  } catch {
    // Not a full URL: a bare query string such as "?a=1&b=2" or "a=1".
    if (/^\??[^\s=?#&]+=\S*$/.test(trimmed)) search = trimmed;
    else return null;
  }
  const rows = [...new URLSearchParams(search).entries()].map(([key, value]) => ({ key, value }));
  return { url, rows };
}

export const urlTool: InstantTool = {
  run(input, options) {
    const text = input.text;
    if (!text) return [];
    const mode: UrlMode = options.mode === 'decode' ? 'decode' : 'encode';
    const scope: UrlScope = options.scope === 'url' ? 'url' : 'component';
    const out: InstantOutput[] = [];
    try {
      const result = mode === 'encode' ? encodeText(text, scope) : decodeText(text, options.plusAsSpace === true);
      out.push({ kind: 'text', label: mode === 'encode' ? 'Encoded' : 'Decoded', text: result });
    } catch (err) {
      out.push({ kind: 'message', tone: 'error', text: err instanceof Error ? err.message : String(err) });
    }
    // The query viewer reads the decoded form, so it works whichever way the text came in.
    const query = queryOf(text);
    if (query?.url) {
      const u = query.url;
      out.push({
        kind: 'table',
        label: 'URL parts',
        columns: ['Part', 'Value'],
        rows: [
          ['Scheme', u.protocol.replace(/:$/, '')],
          ['Host', u.hostname],
          ...(u.port ? [['Port', u.port]] : []),
          ['Path', decodeSafe(u.pathname)],
          ...(u.hash ? [['Fragment', decodeSafe(u.hash.slice(1))]] : []),
          ...(u.username ? [['User', decodeSafe(u.username)]] : []),
        ],
      });
    }
    if (query && query.rows.length > 0) {
      out.push({
        kind: 'table',
        label: `Query parameters (${query.rows.length})`,
        columns: ['Name', 'Value'],
        rows: query.rows.map((r) => [r.key, r.value]),
        filename: 'query-parameters.csv',
      });
    }
    return out;
  },
};

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
