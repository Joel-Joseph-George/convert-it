/**
 * QR code reading: the browser's BarcodeDetector where it exists (Chrome on
 * Android and macOS, Edge), jsQR everywhere else. Both run on the device.
 */

export interface QrHit {
  text: string;
}

export type QrKind = 'link' | 'wifi' | 'email' | 'phone' | 'text';

export interface ClassifiedQr {
  kind: QrKind;
  text: string;
  /** Only for http(s) links: the parsed URL, to show and let the user open. */
  url?: URL;
  wifi?: { ssid: string; security: string; password: string; hidden: boolean };
}

/** Largest side the jsQR fallback scans at; bigger pictures are scaled down first (faster, and QR codes survive it). */
const MAX_SIDE = 1600;

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<{ rawValue: string }[]>;
}
interface BarcodeDetectorCtor {
  new (options: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

let detector: Promise<BarcodeDetectorLike | null> | null = null;

/** The native QR detector, or null when the browser has none (Firefox, Safari on macOS, desktop Linux). */
export function nativeDetector(): Promise<BarcodeDetectorLike | null> {
  detector ??= (async () => {
    const Ctor = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    if (!Ctor) return null;
    try {
      const formats = (await Ctor.getSupportedFormats?.()) ?? ['qr_code'];
      return formats.includes('qr_code') ? new Ctor({ formats: ['qr_code'] }) : null;
    } catch {
      return null;
    }
  })();
  return detector;
}

/** For tests: forget the cached detector. */
export function resetDetector(): void {
  detector = null;
}

type Drawable = HTMLVideoElement | ImageBitmap | HTMLCanvasElement | HTMLImageElement;

function sizeOf(source: Drawable): [number, number] {
  if (source instanceof HTMLVideoElement) return [source.videoWidth, source.videoHeight];
  if (source instanceof HTMLImageElement) return [source.naturalWidth, source.naturalHeight];
  return [source.width, source.height];
}

let canvas: HTMLCanvasElement | null = null;

async function scanWithJsQr(source: Drawable): Promise<QrHit[]> {
  const [w, h] = sizeOf(source);
  if (!w || !h) return [];
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  canvas ??= document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(source, 0, 0, cw, ch);
  const { data } = ctx.getImageData(0, 0, cw, ch);
  const { default: jsQR } = await import('jsqr');
  const found = jsQR(data, cw, ch, { inversionAttempts: 'attemptBoth' });
  return found ? [{ text: found.data }] : [];
}

/** Every QR code found in a picture or video frame. */
export async function scanSource(source: Drawable, { forceFallback = false } = {}): Promise<QrHit[]> {
  const native = forceFallback ? null : await nativeDetector();
  if (native) {
    try {
      const codes = await native.detect(source);
      const hits = codes.map((c) => ({ text: c.rawValue })).filter((c) => c.text);
      if (hits.length) return hits;
    } catch {
      // Some sources (e.g. a video that isn't ready) throw; jsQR gets a go below.
    }
  }
  return scanWithJsQr(source);
}

export async function scanFile(file: Blob, options?: { forceFallback?: boolean }): Promise<QrHit[]> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This picture could not be opened.');
  }
  try {
    return await scanSource(bitmap, options);
  } finally {
    bitmap.close();
  }
}

function unescapeWifi(value: string): string {
  return value.replace(/\\([\\;,:"])/g, '$1');
}

/** WIFI:T:WPA;S:name;P:pass;H:true;; → its fields. */
export function parseWifi(text: string): ClassifiedQr['wifi'] | null {
  if (!/^WIFI:/i.test(text)) return null;
  const fields: Record<string, string> = {};
  const re = /([A-Z]):((?:\\.|[^;])*);/gi;
  for (const m of text.slice(5).matchAll(re)) fields[(m[1] as string).toUpperCase()] = unescapeWifi(m[2] as string);
  if (!fields.S) return null;
  return { ssid: fields.S, security: fields.T || 'nopass', password: fields.P ?? '', hidden: /^true$/i.test(fields.H ?? '') };
}

/** What a scanned text is. Only http and https become links; javascript:, data: and the like stay plain text. */
export function classify(text: string): ClassifiedQr {
  const trimmed = text.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return { kind: 'link', text, url: new URL(trimmed) };
    } catch {
      return { kind: 'text', text };
    }
  }
  const wifi = parseWifi(trimmed);
  if (wifi) return { kind: 'wifi', text, wifi };
  if (/^mailto:/i.test(trimmed)) return { kind: 'email', text };
  if (/^tel:/i.test(trimmed)) return { kind: 'phone', text };
  return { kind: 'text', text };
}
