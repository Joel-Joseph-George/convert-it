import { toDataUrl } from './base64';
import { formatBytes, type InstantOutput, type InstantTool } from './types';

/**
 * Image to Base64: a data URL, an <img> tag and a CSS background for each
 * picture. Decoding goes the other way in the Base64 tool. Only the file's
 * bytes are read; nothing is rendered except the preview, which is an <img>.
 */

const MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
};

/** Data URLs past this size bloat pages and stylesheets; the tool says so. */
export const LARGE_DATA_URL_BYTES = 100 * 1024;

export function imageMime(file: File): string {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXTENSION[ext] ?? (file.type.startsWith('image/') ? file.type : 'application/octet-stream');
}

/** Escape text for an HTML attribute. */
export function escapeAttribute(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** "my-photo_2024.png" → "my photo 2024", for a starting alt text. */
export function altFromName(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '');
  return stem.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Image';
}

export function imgSnippet(dataUrl: string, name: string, size?: { width: number; height: number }): string {
  const dims = size ? ` width="${size.width}" height="${size.height}"` : '';
  return `<img src="${dataUrl}" alt="${escapeAttribute(altFromName(name))}"${dims}>`;
}

export function cssSnippet(dataUrl: string): string {
  return `background-image: url("${dataUrl}");`;
}

async function naturalSize(blob: Blob): Promise<{ width: number; height: number } | undefined> {
  if (typeof createImageBitmap !== 'function' || blob.type === 'image/svg+xml') return undefined;
  try {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return undefined;
  }
}

export const imageToBase64: InstantTool = {
  async run(input) {
    const out: InstantOutput[] = [];
    for (const file of input.files ?? []) {
      const mime = imageMime(file);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const dataUrl = toDataUrl(bytes, mime);
      const typed = new Blob([bytes as BlobPart], { type: mime });
      const size = await naturalSize(typed);
      const stem = file.name.replace(/\.[^.]+$/, '') || 'image';
      out.push({
        kind: 'stats',
        items: [
          { label: 'File', value: formatBytes(file.size) },
          { label: 'Data URL', value: formatBytes(dataUrl.length) },
          { label: 'Type', value: mime.replace('image/', '').toUpperCase() },
          { label: 'Size', value: size ? `${size.width} × ${size.height}` : '—' },
        ],
      });
      if (file.size > LARGE_DATA_URL_BYTES) {
        out.push({
          kind: 'message',
          tone: 'info',
          text: `${file.name} is ${formatBytes(file.size)}. Data URLs are a third larger than the file and can't be cached on their own, so they suit small icons best.`,
        });
      }
      out.push({ kind: 'image', label: `Preview of ${file.name}`, blob: typed, filename: file.name, alt: altFromName(file.name) });
      out.push({ kind: 'text', label: `Data URL (${file.name})`, text: dataUrl, filename: `${stem}.datauri.txt`, mime: 'text/plain' });
      out.push({ kind: 'text', label: `HTML <img> tag (${file.name})`, text: imgSnippet(dataUrl, file.name, size), filename: `${stem}.img.html`, mime: 'text/html' });
      out.push({ kind: 'text', label: `CSS background (${file.name})`, text: cssSnippet(dataUrl), filename: `${stem}.background.css`, mime: 'text/css' });
    }
    return out;
  },
};
