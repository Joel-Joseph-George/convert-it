import { unzipSync } from 'fflate';
import { gunzipLimited, gunzippedName, isGzip, isTar, readTar } from './tarExtract';
import { formatBytes, type InstantOutput, type InstantTool } from './types';

export interface ZipEntryInfo {
  name: string;
  /** Uncompressed size in bytes. */
  size: number;
  /** Last-modified time, if the archive records one. */
  modified: Date | null;
  directory: boolean;
}

/** Above this many entries, only the first ones get their own download. */
export const MAX_FILE_RESULTS = 200;
/** Refuse archives that expand past this (a ZIP bomb, or simply too big for memory). */
export const MAX_EXPANDED_BYTES = 1024 * 1024 * 1024;

function dosDate(date: number, time: number): Date | null {
  if (date === 0) return null;
  const year = ((date >> 9) & 0x7f) + 1980;
  const month = ((date >> 5) & 0x0f) - 1;
  const day = date & 0x1f;
  const d = new Date(year, month, day, (time >> 11) & 0x1f, (time >> 5) & 0x3f, (time & 0x1f) * 2);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * List a ZIP's entries from its central directory: names, sizes and dates
 * (fflate doesn't expose dates). Uses the extended-timestamp field when
 * present, the DOS date otherwise.
 */
export function listZipEntries(bytes: Uint8Array): ZipEntryInfo[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new Error('This is not a ZIP file, or it is damaged.');
  let count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  // ZIP64: the real count and offset are in the ZIP64 end record.
  if ((count === 0xffff || offset === 0xffffffff) && eocd >= 20 && view.getUint32(eocd - 20, true) === 0x07064b50) {
    const z64 = Number(view.getBigUint64(eocd - 12, true));
    if (view.getUint32(z64, true) === 0x06064b50) {
      count = Number(view.getBigUint64(z64 + 32, true));
      offset = Number(view.getBigUint64(z64 + 48, true));
    }
  }
  const decoder = new TextDecoder();
  const latin1 = new TextDecoder('latin1');
  const entries: ZipEntryInfo[] = [];
  let p = offset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) break;
    const flags = view.getUint16(p + 8, true);
    const time = view.getUint16(p + 12, true);
    const date = view.getUint16(p + 14, true);
    let size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const rawName = bytes.subarray(p + 46, p + 46 + nameLen);
    const name = (flags & 0x800 ? decoder : latin1).decode(rawName);
    let modified = dosDate(date, time);
    // Extra fields: 0x5455 extended timestamp (Unix mtime), 0x0001 ZIP64 sizes.
    let e = p + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = view.getUint16(e, true);
      const len = view.getUint16(e + 2, true);
      if (id === 0x5455 && len >= 5 && (bytes[e + 4] ?? 0) & 1) {
        modified = new Date(view.getUint32(e + 5, true) * 1000);
      } else if (id === 0x0001 && size === 0xffffffff && len >= 8) {
        size = Number(view.getBigUint64(e + 4, true));
      }
      e += 4 + len;
    }
    entries.push({ name, size, modified, directory: name.endsWith('/') });
    p = extraEnd + commentLen;
  }
  return entries;
}

/** Last part of a path inside the archive: "docs/a/readme.txt" → "readme.txt". */
export function fileNameOf(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path;
}

/** Extract every file (not folders) from a ZIP. */
export function extractZip(bytes: Uint8Array): Record<string, Uint8Array> {
  let expanded = 0;
  return unzipSync(bytes, {
    filter: (file) => {
      if (file.name.endsWith('/')) return false;
      expanded += file.originalSize;
      if (expanded > MAX_EXPANDED_BYTES) throw new Error('This ZIP expands to more than 1 GB, too much to open in the browser.');
      return true;
    },
  });
}

function formatDate(d: Date | null): string {
  if (!d) return '';
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Open a ZIP, TAR, TAR.GZ or GZ: the listing and every file's bytes. The format is read from the bytes, not the name. */
export function openArchive(bytes: Uint8Array, name: string): { entries: ZipEntryInfo[]; contents: Record<string, Uint8Array> } {
  let data = bytes;
  let inner = name;
  if (isGzip(data)) {
    data = gunzipLimited(data, MAX_EXPANDED_BYTES);
    inner = gunzippedName(name);
    if (!isTar(data)) {
      const file = fileNameOf(inner);
      return { entries: [{ name: file, size: data.length, modified: null, directory: false }], contents: { [file]: data } };
    }
  }
  if (isTar(data)) {
    const tar = readTar(data, MAX_EXPANDED_BYTES);
    // No prototype: an entry named __proto__ must stay a plain key.
    const contents = Object.create(null) as Record<string, Uint8Array>;
    const entries: ZipEntryInfo[] = [];
    for (const e of tar) {
      // A path can appear twice in a tar; the later copy wins, as when unpacking.
      if (!(e.name in contents)) entries.push({ name: e.name, size: e.size, modified: e.modified, directory: false });
      contents[e.name] = e.data;
    }
    return { entries, contents };
  }
  // Anything else is tried as a ZIP: a self-extracting archive has a program before the ZIP data.
  try {
    return { entries: listZipEntries(data), contents: extractZip(data) };
  } catch (err) {
    if (data[0] === 0x50 && data[1] === 0x4b) throw err;
    throw new Error(`${inner} is not a ZIP, TAR or GZ file, or it is damaged.`, { cause: err });
  }
}

export const zipExtract: InstantTool = {
  async run(input) {
    const zip = input.files?.[0];
    if (!zip) return [];
    const bytes = new Uint8Array(await zip.arrayBuffer());
    let entries: ZipEntryInfo[];
    let contents: Record<string, Uint8Array>;
    try {
      ({ entries, contents } = openArchive(bytes, zip.name));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const hint = /encrypt/i.test(message) ? 'Password-protected ZIPs can’t be opened here.' : message;
      return [{ kind: 'message', tone: 'error', text: `Could not open ${zip.name}: ${hint}` }];
    }
    const files = entries.filter((e) => !e.directory);
    const out: InstantOutput[] = [
      {
        kind: 'message',
        tone: 'ok',
        text: `${files.length} ${files.length === 1 ? 'file' : 'files'}, ${formatBytes(files.reduce((s, e) => s + e.size, 0))} unpacked.`,
      },
      {
        kind: 'table',
        label: 'Contents',
        columns: ['Name', 'Size', 'Modified'],
        rows: files.map((e) => [e.name, formatBytes(e.size), formatDate(e.modified)]),
        filename: `${fileNameOf(zip.name).replace(/\.(zip|tar|tgz|tar\.gz|gz)$/i, '')}-contents.csv`,
      },
    ];
    const names = Object.keys(contents);
    for (const name of names.slice(0, MAX_FILE_RESULTS)) {
      const data = contents[name] as Uint8Array;
      out.push({
        kind: 'file',
        label: name,
        blob: new Blob([data as BlobPart]),
        filename: fileNameOf(name),
      });
    }
    if (names.length > MAX_FILE_RESULTS) {
      out.push({
        kind: 'message',
        tone: 'info',
        text: `Showing downloads for the first ${MAX_FILE_RESULTS} of ${names.length} files.`,
      });
    }
    return out;
  },
};
