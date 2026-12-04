import { EngineError } from './types';

/**
 * The logo option of the watermark tools. The options panel stores the picked
 * image as a data URL (an `image` option); these helpers turn it back into
 * bytes or a drawable image.
 */

export interface DecodedDataUrl {
  mime: string;
  bytes: Uint8Array;
}

/** Split a `data:` URL into its type and bytes. Returns null for anything else. */
export function decodeDataUrl(value: string): DecodedDataUrl | null {
  const match = /^data:([^;,]*)(;[^,]*)?,(.*)$/s.exec(value.trim());
  if (!match) return null;
  const mime = (match[1] || 'text/plain').toLowerCase();
  const params = match[2] ?? '';
  const payload = match[3] ?? '';
  try {
    if (/;base64/i.test(params)) {
      const binary = atob(payload.replace(/\s+/g, ''));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return { mime, bytes };
    }
    return { mime, bytes: new TextEncoder().encode(decodeURIComponent(payload)) };
  } catch {
    return null;
  }
}

/** The kind of image the bytes really are, from their first bytes. */
export function sniffImage(bytes: Uint8Array): 'png' | 'jpg' | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return null;
}

function noLogo(): EngineError {
  return new EngineError('INVALID_OPTIONS', 'Choose a logo image (PNG, JPG, WebP or SVG) first.');
}

/** The logo as something a canvas can draw. */
export async function loadLogo(value: unknown): Promise<ImageBitmap> {
  const decoded = typeof value === 'string' ? decodeDataUrl(value) : null;
  if (!decoded || decoded.bytes.length === 0) throw noLogo();
  try {
    const blob = new Blob([decoded.bytes as BlobPart], { type: decoded.mime });
    if (decoded.mime === 'image/svg+xml') {
      // createImageBitmap can't read SVG; go through an <img>.
      const url = URL.createObjectURL(blob);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return await createImageBitmap(img);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    return await createImageBitmap(blob);
  } catch {
    throw new EngineError('INVALID_OPTIONS', "The logo couldn't be read. Try a PNG or JPG.");
  }
}

/** The logo as PNG or JPEG bytes, the two kinds a PDF can embed. Other images are redrawn as PNG. */
export async function logoForPdf(value: unknown): Promise<{ bytes: Uint8Array; kind: 'png' | 'jpg' }> {
  const decoded = typeof value === 'string' ? decodeDataUrl(value) : null;
  if (!decoded || decoded.bytes.length === 0) throw noLogo();
  const kind = sniffImage(decoded.bytes);
  if (kind) return { bytes: decoded.bytes, kind };
  const bitmap = await loadLogo(value);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new EngineError('CONVERSION_FAILED', "Your browser couldn't draw the logo.");
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new EngineError('CONVERSION_FAILED', "Your browser couldn't draw the logo.");
  return { bytes: new Uint8Array(await blob.arrayBuffer()), kind: 'png' };
}
