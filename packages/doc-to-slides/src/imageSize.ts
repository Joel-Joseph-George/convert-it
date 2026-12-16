/**
 * Reads a picture's width and height from the header of a base64 data URL
 * (PNG, JPEG, GIF, BMP or WebP), so pictures keep their shape on the slide.
 * No browser needed. Unknown formats get 4 × 3.
 */
export function imageSize(src: string): { w: number; h: number } {
  const fallback = { w: 4, h: 3 };
  const comma = src.indexOf(',');
  if (!src.startsWith('data:') || comma < 0 || !src.slice(0, comma).includes(';base64')) return fallback;
  let bytes: Uint8Array;
  try {
    // The header is near the start, except in a JPEG; 64 KB covers nearly every one.
    // atob wants whole 4-character groups (padding included).
    const b64 = src.slice(comma + 1, comma + 1 + 87_384).replace(/[^A-Za-z0-9+/=]/g, '');
    const bin = atob(b64.slice(0, b64.length - (b64.length % 4)));
    bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return fallback;
  }
  const u16 = (i: number, le = false): number => (le ? bytes[i]! | (bytes[i + 1]! << 8) : (bytes[i]! << 8) | bytes[i + 1]!);
  const u32 = (i: number): number => ((bytes[i]! << 24) | (bytes[i + 1]! << 16) | (bytes[i + 2]! << 8) | bytes[i + 3]!) >>> 0;
  const ok = (w: number, h: number): { w: number; h: number } => (w > 0 && h > 0 ? { w, h } : fallback);
  const n = bytes.length;

  // PNG: width and height in the IHDR chunk.
  if (n >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50) return ok(u32(16), u32(20));
  // GIF
  if (n >= 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return ok(u16(6, true), u16(8, true));
  // BMP
  if (n >= 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const w = bytes[18]! | (bytes[19]! << 8) | (bytes[20]! << 16) | (bytes[21]! << 24);
    const h = bytes[22]! | (bytes[23]! << 8) | (bytes[24]! << 16) | (bytes[25]! << 24);
    return ok(Math.abs(w), Math.abs(h));
  }
  // WebP (lossy, lossless and extended).
  if (n >= 30 && bytes[0] === 0x52 && bytes[8] === 0x57 && bytes[9] === 0x45) {
    const kind = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
    if (kind === 'VP8 ') return ok(u16(26, true) & 0x3fff, u16(28, true) & 0x3fff);
    if (kind === 'VP8L') {
      const b = (i: number): number => bytes[21 + i]!;
      return ok(1 + (((b(1) & 0x3f) << 8) | b(0)), 1 + (((b(3) & 0xf) << 10) | (b(2) << 2) | ((b(1) & 0xc0) >> 6)));
    }
    if (kind === 'VP8X') return ok(1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16)), 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16)));
  }
  // JPEG: walk the segments to the frame header (SOF0–SOF15, except DHT, JPG and DAC).
  if (n >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < n) {
      if (bytes[i] !== 0xff) return fallback;
      const marker = bytes[i + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return ok(u16(i + 7), u16(i + 5));
      i += 2 + u16(i + 2);
    }
  }
  return fallback;
}
