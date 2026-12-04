import { baseName, formatBytes, type InstantOutput, type InstantTool } from './types';

/** Bytes to Base64, a slice at a time so big files don't overflow the call stack. */
export function bytesToBase64(bytes: Uint8Array, urlSafe = false): string {
  let out = '';
  const CHUNK = 8192 * 3; // A multiple of 3: no padding in the middle.
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += btoa(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
  }
  return urlSafe ? out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : out;
}

export interface DecodedBase64 {
  bytes: Uint8Array;
  /** MIME type from a data: URL, if there was one. */
  mime?: string;
}

/**
 * Base64 (standard or URL-safe, with or without padding, wrapped or not, or a
 * whole data: URL) to bytes. Throws on anything that isn't Base64.
 */
export function base64ToBytes(input: string): DecodedBase64 {
  let text = input.trim();
  let mime: string | undefined;
  const dataUrl = /^data:([^,]*?),/i.exec(text);
  if (dataUrl) {
    const meta = dataUrl[1] ?? '';
    text = text.slice(dataUrl[0].length);
    mime = meta.split(';')[0] || 'text/plain';
    if (!/;base64$/i.test(meta)) {
      // A plain (percent-encoded) data URL.
      return { bytes: new TextEncoder().encode(decodeURIComponent(text)), mime };
    }
  }
  text = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.replace(/=+$/, '').length % 4 === 1) {
    throw new Error('This isn’t valid Base64.');
  }
  text = text.replace(/=+$/, '');
  text += '='.repeat((4 - (text.length % 4)) % 4);
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, mime };
}

export function encodeText(text: string, urlSafe = false): string {
  return bytesToBase64(new TextEncoder().encode(text), urlSafe);
}

export function toDataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime || 'application/octet-stream'};base64,${bytesToBase64(bytes)}`;
}

/** The bytes as text, if they are UTF-8 text (no stray control characters); null otherwise. */
export function asText(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    // eslint-disable-next-line no-control-regex
    return /[\u0000-\u0008\u000e-\u001f\u007f]/.test(text) ? null : text;
  } catch {
    return null;
  }
}

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf',
  'application/json': 'json',
  'application/zip': 'zip',
  'text/plain': 'txt',
  'text/html': 'html',
  'text/csv': 'csv',
  'audio/mpeg': 'mp3',
  'video/mp4': 'mp4',
};

/** A file type from the first bytes, for naming decoded files that came without a data: URL. */
export function sniffMime(bytes: Uint8Array): string | undefined {
  const starts = (...sig: number[]): boolean => sig.every((b, i) => bytes[i] === b);
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'application/pdf';
  if (starts(0x50, 0x4b, 0x03, 0x04)) return 'application/zip';
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp';
  return undefined;
}

export function extensionFor(mime: string | undefined): string {
  return (mime && EXTENSIONS[mime.toLowerCase()]) || 'bin';
}

async function decodeOutputs(source: string, name: string): Promise<InstantOutput[]> {
  let decoded: DecodedBase64;
  try {
    decoded = base64ToBytes(source);
  } catch (err) {
    return [{ kind: 'message', tone: 'error', text: err instanceof Error ? err.message : String(err) }];
  }
  const { bytes } = decoded;
  const text = asText(bytes);
  const mime = decoded.mime ?? sniffMime(bytes) ?? (text !== null ? 'text/plain' : undefined);
  const out: InstantOutput[] = [];
  if (text !== null && !mime?.startsWith('image/')) {
    out.push({ kind: 'text', label: 'Decoded text', text, filename: `${name}.txt`, mime: 'text/plain' });
  }
  const blob = new Blob([bytes as BlobPart], { type: mime ?? 'application/octet-stream' });
  if (mime?.startsWith('image/')) {
    out.push({ kind: 'image', label: 'Decoded image', blob, filename: `${name}.${extensionFor(mime)}`, alt: 'The decoded image' });
  } else {
    out.push({ kind: 'file', label: 'Decoded file', blob, filename: `${name}.${extensionFor(mime)}`, detail: mime ?? 'binary data' });
  }
  return out;
}

export const base64: InstantTool = {
  async run(input, options) {
    const decode = options.mode === 'decode';
    const urlSafe = options.urlSafe === true;
    const dataUrl = options.dataUrl === true;
    const files = input.files ?? [];
    const out: InstantOutput[] = [];

    if (input.text) {
      if (decode) out.push(...(await decodeOutputs(input.text, baseName(input, 'decoded'))));
      else {
        const encoded = dataUrl ? toDataUrl(new TextEncoder().encode(input.text), 'text/plain;charset=utf-8') : encodeText(input.text, urlSafe);
        out.push({ kind: 'text', label: 'Base64', text: encoded, filename: `${baseName(input, 'text')}.b64.txt`, mime: 'text/plain' });
      }
    }

    for (const file of files) {
      const stem = file.name.replace(/\.[^.]+$/, '') || file.name;
      if (decode) {
        out.push(...(await decodeOutputs(await file.text(), stem)));
        continue;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const encoded = dataUrl ? toDataUrl(bytes, file.type) : bytesToBase64(bytes, urlSafe);
      out.push({
        kind: 'text',
        label: `${file.name} (${formatBytes(file.size)})`,
        text: encoded,
        filename: `${file.name}.b64.txt`,
        mime: 'text/plain',
      });
    }
    return out;
  },
};
