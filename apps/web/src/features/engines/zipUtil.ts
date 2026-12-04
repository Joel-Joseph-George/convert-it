import { Zip, ZipPassThrough, strToU8 } from 'fflate';

export interface ZipFileEntry {
  name: string;
  data: Uint8Array | string | Blob;
}

/** Above this total, "Download all" asks before zipping. */
export const LARGE_ZIP_BYTES = 1024 * 1024 * 1024;

/** How much of a file is read at a time. */
const READ_CHUNK = 4 * 1024 * 1024;
/** In-memory ZIP chunks are folded into a Blob part at this size, so the browser can keep them out of the JS heap. */
const FOLD_AT = 16 * 1024 * 1024;

/**
 * Give every entry a distinct name: `a.webp`, `a (1).webp`, `a (2).webp`.
 * Compared case-insensitively so extraction on macOS/Windows doesn't overwrite files.
 */
export function dedupeZipNames(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let candidate = name;
    for (let n = 1; taken.has(candidate.toLowerCase()); n++) {
      candidate = `${base} (${n})${ext}`;
    }
    taken.add(candidate.toLowerCase());
    return candidate;
  });
}

function entrySize(data: ZipFileEntry['data']): number {
  if (typeof data === 'string') return data.length;
  return data instanceof Blob ? data.size : data.byteLength;
}

export function totalZipBytes(entries: readonly ZipFileEntry[]): number {
  return entries.reduce((sum, e) => sum + entrySize(e.data), 0);
}

/**
 * Write a ZIP to `write` chunk by chunk. Files are stored, not compressed
 * (results are already-compressed media), and read in slices, so neither the
 * files nor the archive have to sit in memory whole.
 */
export async function streamZip(
  entries: readonly ZipFileEntry[],
  write: (chunk: Uint8Array) => Promise<void> | void,
  onProgress?: (fraction: number) => void
): Promise<void> {
  const names = dedupeZipNames(entries.map((e) => e.name));
  const total = Math.max(1, totalZipBytes(entries));
  let done = 0;

  // fflate calls ondata synchronously; queue the writes so a slow disk applies back-pressure.
  let pending: Promise<void> = Promise.resolve();
  let failure: unknown = null;
  const finished = new Promise<void>((resolve, reject) => {
    const zip = new Zip((err, chunk, final) => {
      if (err) {
        failure = err;
        reject(err);
        return;
      }
      pending = pending.then(() => write(chunk));
      if (final) pending.then(resolve, reject);
    });

    void (async () => {
      try {
        for (const [i, entry] of entries.entries()) {
          const file = new ZipPassThrough(names[i] as string);
          zip.add(file);
          const data = typeof entry.data === 'string' ? strToU8(entry.data) : entry.data;
          if (data instanceof Blob) {
            if (data.size === 0) file.push(new Uint8Array(0), true);
            for (let offset = 0; offset < data.size; offset += READ_CHUNK) {
              const slice = new Uint8Array(await data.slice(offset, offset + READ_CHUNK).arrayBuffer());
              const last = offset + READ_CHUNK >= data.size;
              file.push(slice, last);
              done += slice.byteLength;
              onProgress?.(done / total);
              await pending; // Don't read ahead of the writer.
              if (failure) return;
            }
          } else {
            file.push(data, true);
            done += data.byteLength;
            onProgress?.(done / total);
            await pending;
          }
        }
        zip.end();
      } catch (err) {
        reject(err);
      }
    })();
  });
  await finished;
  await pending;
}

/** Build a ZIP in memory, as a Blob made of parts rather than one big buffer. */
export async function createZipArchive(
  entries: readonly ZipFileEntry[],
  onProgress?: (fraction: number) => void
): Promise<Blob> {
  const parts: BlobPart[] = [];
  let chunks: Uint8Array[] = [];
  let buffered = 0;
  const fold = (): void => {
    if (chunks.length === 0) return;
    parts.push(new Blob(chunks as BlobPart[]));
    chunks = [];
    buffered = 0;
  };
  await streamZip(
    entries,
    (chunk) => {
      chunks.push(chunk);
      buffered += chunk.byteLength;
      if (buffered >= FOLD_AT) fold();
    },
    onProgress
  );
  fold();
  return new Blob(parts, { type: 'application/zip' });
}

interface SaveFilePickerWindow {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<{
    createWritable: () => Promise<{
      write: (data: Uint8Array) => Promise<void>;
      close: () => Promise<void>;
      abort: () => Promise<void>;
    }>;
  }>;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Save a ZIP of these files. Where the browser can (Chrome and Edge desktop),
 * it is written straight to a file the user picks; elsewhere it is built as a
 * Blob and downloaded. Returns false if the user cancelled the file picker.
 *
 * Call it straight from a click: the file picker needs a recent user gesture.
 */
export async function saveZip(
  entries: readonly ZipFileEntry[],
  filename: string,
  onProgress?: (fraction: number) => void
): Promise<boolean> {
  const picker = (window as unknown as SaveFilePickerWindow).showSaveFilePicker;
  if (picker) {
    let handle;
    try {
      handle = await picker({
        suggestedName: filename,
        types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }],
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return false;
      handle = undefined; // No user gesture or not allowed here: fall back to a download.
    }
    if (handle) {
      const writable = await handle.createWritable();
      try {
        await streamZip(entries, (chunk) => writable.write(chunk), onProgress);
        await writable.close();
      } catch (err) {
        await writable.abort().catch(() => undefined);
        throw err;
      }
      return true;
    }
  }
  downloadBlob(await createZipArchive(entries, onProgress), filename);
  return true;
}
