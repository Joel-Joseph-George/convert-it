export interface ZipFileEntry {
  name: string;
  data: Uint8Array | string | Blob;
}

/** Above this total, "Download all" asks before zipping. */
export const LARGE_ZIP_BYTES = 1024 * 1024 * 1024;

function entrySize(data: ZipFileEntry['data']): number {
  if (typeof data === 'string') return data.length;
  return data instanceof Blob ? data.size : data.byteLength;
}

export function totalZipBytes(entries: readonly ZipFileEntry[]): number {
  return entries.reduce((sum, e) => sum + entrySize(e.data), 0);
}
