import { Gunzip } from 'fflate';

/**
 * .tar, .tar.gz/.tgz and .gz for Extract Archive. Gzip is inflated with
 * fflate in chunks so a "gzip bomb" stops at the size limit instead of
 * filling memory; tar is read here (ustar, pax and GNU long names).
 */

export interface TarEntry {
  name: string;
  size: number;
  modified: Date | null;
  data: Uint8Array;
}

export const isGzip = (b: Uint8Array): boolean => b[0] === 0x1f && b[1] === 0x8b;

/** "ustar" at offset 257, or an old-style header whose checksum adds up. */
export function isTar(b: Uint8Array): boolean {
  if (b.length < 512) return false;
  if (String.fromCharCode(...b.subarray(257, 262)) === 'ustar') return true;
  const stored = octal(b, 148, 8);
  if (!Number.isFinite(stored) || stored <= 0) return false;
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : (b[i] ?? 0);
  return sum === stored;
}

/** Inflate gzip, stopping with an error past `limit` bytes. */
export function gunzipLimited(bytes: Uint8Array, limit: number): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const stream = new Gunzip((chunk) => {
    total += chunk.length;
    if (total > limit) throw new Error(`This file expands to more than ${Math.round(limit / 1024 / 1024)} MB, too much to open in the browser.`);
    chunks.push(chunk);
  });
  const STEP = 1 << 20;
  for (let i = 0; i < bytes.length; i += STEP) stream.push(bytes.subarray(i, i + STEP), i + STEP >= bytes.length);
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

const decoder = new TextDecoder();

function text(b: Uint8Array, start: number, length: number): string {
  const field = b.subarray(start, start + length);
  const end = field.indexOf(0);
  return decoder.decode(end === -1 ? field : field.subarray(0, end));
}

/** Octal numbers, or base-256 (GNU) when the top bit of the first byte is set. */
function octal(b: Uint8Array, start: number, length: number): number {
  if (((b[start] ?? 0) & 0x80) !== 0) {
    let n = (b[start] ?? 0) & 0x7f;
    for (let i = 1; i < length; i++) n = n * 256 + (b[start + i] ?? 0);
    return n;
  }
  const s = text(b, start, length).trim();
  return s ? parseInt(s, 8) : 0;
}

/** pax "key=value" records: "27 path=some/long/name.txt\n". */
function paxRecords(data: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  const s = decoder.decode(data);
  let i = 0;
  while (i < s.length) {
    const space = s.indexOf(' ', i);
    const len = parseInt(s.slice(i, space), 10);
    if (!(len > 0) || space === -1) break;
    const record = s.slice(space + 1, i + len - 1);
    const eq = record.indexOf('=');
    if (eq > 0) out[record.slice(0, eq)] = record.slice(eq + 1);
    i += len;
  }
  return out;
}

/** Every regular file in a tar, in order. Folders, links and devices are skipped. */
export function readTar(b: Uint8Array, limit: number): TarEntry[] {
  const entries: TarEntry[] = [];
  let p = 0;
  let longName: string | null = null;
  let pax: Record<string, string> = {};
  let expanded = 0;
  while (p + 512 <= b.length) {
    const header = b.subarray(p, p + 512);
    if (header.every((x) => x === 0)) break;
    const size = octal(header, 124, 12);
    if (!Number.isFinite(size) || size < 0 || p + 512 + size > b.length) throw new Error('This archive is damaged or cut short.');
    const type = String.fromCharCode(header[156] ?? 0);
    const data = b.subarray(p + 512, p + 512 + size);
    p += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') {
      longName = text(data, 0, data.length);
      continue;
    }
    if (type === 'x') {
      pax = paxRecords(data);
      continue;
    }
    if (type === 'g') continue;
    const prefix = String.fromCharCode(...header.subarray(257, 262)) === 'ustar' ? text(header, 345, 155) : '';
    const name = pax.path ?? longName ?? (prefix ? `${prefix}/${text(header, 0, 100)}` : text(header, 0, 100));
    const mtime = pax.mtime ? Number(pax.mtime) : octal(header, 136, 12);
    longName = null;
    pax = {};
    if (type !== '0' && type !== '\0' && type !== '7') continue;
    if (!name || name.endsWith('/')) continue;
    expanded += size;
    if (expanded > limit) throw new Error(`This archive expands to more than ${Math.round(limit / 1024 / 1024)} MB, too much to open in the browser.`);
    entries.push({ name, size, modified: mtime > 0 ? new Date(mtime * 1000) : null, data });
  }
  return entries;
}

/** "logs.tar.gz" → "logs.tar", "logs.tgz" → "logs.tar", "notes.txt.gz" → "notes.txt". */
export function gunzippedName(name: string): string {
  if (/\.tgz$/i.test(name)) return name.replace(/\.tgz$/i, '.tar');
  return name.replace(/\.gz$/i, '') || 'file';
}
