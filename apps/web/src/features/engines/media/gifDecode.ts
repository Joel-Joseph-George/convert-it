import { EngineError } from '../types';

/**
 * A small animated-GIF decoder: every frame as full RGBA pictures, with its
 * delay, after applying transparency and the frame disposal rules. It lets
 * Frame Extractor open GIFs, which no browser video decoder reads.
 */

export interface GifFrame {
  /** The whole picture at this frame (width × height × 4 bytes). */
  rgba: Uint8ClampedArray;
  /** How long the frame shows, in seconds. */
  delay: number;
}

export interface DecodedGif {
  width: number;
  height: number;
  frames: GifFrame[];
}

/** Frames with no delay (or a tiny one) play at 10 per second in browsers. */
const DEFAULT_DELAY = 0.1;
/** Enough for any real animation; stops a crafted file from asking for millions. */
export const MAX_GIF_FRAMES = 3000;
/** The decoded pictures together must stay under this many pixels (400 MB of RGBA), so phones cope. */
const MAX_TOTAL_PIXELS = 100_000_000;

function corrupt(): EngineError {
  return new EngineError('FILE_CORRUPT', 'This GIF is damaged or not a GIF.');
}

/** LZW-decode one image's data into palette indexes. */
function lzw(data: Uint8Array, minCodeSize: number, pixelCount: number): Uint8Array {
  const out = new Uint8Array(pixelCount);
  if (minCodeSize < 2 || minCodeSize > 8) throw corrupt();
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  const prefix = new Int16Array(4096);
  const suffix = new Uint8Array(4096);
  const first = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) {
    prefix[i] = -1;
    suffix[i] = i;
    first[i] = i;
  }
  let codeSize = minCodeSize + 1;
  let next = end + 1;
  let prev = -1;
  let bits = 0;
  let buffer = 0;
  let pos = 0;
  let written = 0;
  while (written < pixelCount) {
    while (bits < codeSize) {
      if (pos >= data.length) return out; // Short data: the rest stays index 0, as browsers do.
      buffer |= (data[pos++] ?? 0) << bits;
      bits += 8;
    }
    const code = buffer & ((1 << codeSize) - 1);
    buffer >>= codeSize;
    bits -= codeSize;
    if (code === clear) {
      codeSize = minCodeSize + 1;
      next = end + 1;
      prev = -1;
      continue;
    }
    if (code === end) break;
    let cur = code;
    let top = 0;
    if (prev !== -1 && code >= next) {
      // The KwKwK case: the code being defined right now.
      stack[top++] = first[prev] ?? 0;
      cur = prev;
    } else if (code >= next) {
      throw corrupt();
    }
    while (cur >= clear) {
      stack[top++] = suffix[cur] ?? 0;
      cur = prefix[cur] ?? 0;
      if (top > 4096) throw corrupt();
    }
    stack[top++] = cur;
    const head = cur;
    while (top > 0 && written < pixelCount) out[written++] = stack[--top] ?? 0;
    if (prev !== -1 && next < 4096) {
      prefix[next] = prev;
      suffix[next] = head;
      first[next] = first[prev] ?? 0;
      next++;
      if (next === 1 << codeSize && codeSize < 12) codeSize++;
    }
    prev = code;
  }
  return out;
}

/** Interlaced GIFs store rows in four passes; put them back in order. */
function deinterlace(indexes: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(indexes.length);
  let row = 0;
  for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]] as const) {
    for (let y = start; y < height; y += step) {
      out.set(indexes.subarray(row * width, (row + 1) * width), y * width);
      row++;
    }
  }
  return out;
}

export function decodeGif(bytes: Uint8Array): DecodedGif {
  const sig = String.fromCharCode(...bytes.subarray(0, 6));
  if (sig !== 'GIF87a' && sig !== 'GIF89a') throw corrupt();
  let p = 6;
  const u8 = (): number => {
    if (p >= bytes.length) throw corrupt();
    return bytes[p++] ?? 0;
  };
  const u16 = (): number => u8() | (u8() << 8);
  const width = u16();
  const height = u16();
  if (!width || !height) throw corrupt();
  const flags = u8();
  u8(); // background colour index (browsers show transparency instead)
  u8(); // aspect ratio
  const readTable = (size: number): Uint8Array => {
    const table = bytes.subarray(p, p + size * 3);
    if (table.length < size * 3) throw corrupt();
    p += size * 3;
    return table;
  };
  const globalTable = flags & 0x80 ? readTable(1 << ((flags & 7) + 1)) : null;
  const subBlocks = (): Uint8Array => {
    const parts: Uint8Array[] = [];
    let total = 0;
    for (let len = u8(); len > 0; len = u8()) {
      const part = bytes.subarray(p, p + len);
      if (part.length < len) throw corrupt();
      parts.push(part);
      total += len;
      p += len;
    }
    const all = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
      all.set(part, at);
      at += part.length;
    }
    return all;
  };

  const frames: GifFrame[] = [];
  const canvas = new Uint8ClampedArray(width * height * 4);
  let delay = DEFAULT_DELAY;
  let transparent = -1;
  let disposal = 0;

  while (p < bytes.length) {
    const block = u8();
    if (block === 0x3b) break; // trailer
    if (block === 0x21) {
      const label = u8();
      if (label === 0xf9) {
        const data = subBlocks();
        const packed = data[0] ?? 0;
        disposal = (packed >> 2) & 7;
        const hundredths = (data[1] ?? 0) | ((data[2] ?? 0) << 8);
        delay = hundredths > 1 ? hundredths / 100 : DEFAULT_DELAY;
        transparent = packed & 1 ? (data[3] ?? 0) : -1;
      } else {
        subBlocks();
      }
      continue;
    }
    if (block !== 0x2c) throw corrupt();

    const left = u16();
    const top = u16();
    const w = u16();
    const h = u16();
    const imageFlags = u8();
    const table = imageFlags & 0x80 ? readTable(1 << ((imageFlags & 7) + 1)) : globalTable;
    if (!table) throw corrupt();
    if (frames.length >= MAX_GIF_FRAMES) {
      throw new EngineError('FILE_TOO_LARGE', `This GIF has more than ${MAX_GIF_FRAMES} frames.`);
    }
    if ((frames.length + 1) * width * height > MAX_TOTAL_PIXELS) {
      throw new EngineError('FILE_TOO_LARGE', 'This GIF is too big to open in the browser.');
    }
    const minCode = u8();
    let indexes = lzw(subBlocks(), minCode, w * h);
    if (imageFlags & 0x40) indexes = deinterlace(indexes, w, h);

    const before = disposal === 3 ? canvas.slice() : null;
    for (let y = 0; y < h; y++) {
      const cy = top + y;
      if (cy >= height) break;
      for (let x = 0; x < w; x++) {
        const cx = left + x;
        if (cx >= width) break;
        const index = indexes[y * w + x] ?? 0;
        if (index === transparent || index * 3 + 2 >= table.length) continue;
        const o = (cy * width + cx) * 4;
        canvas[o] = table[index * 3] ?? 0;
        canvas[o + 1] = table[index * 3 + 1] ?? 0;
        canvas[o + 2] = table[index * 3 + 2] ?? 0;
        canvas[o + 3] = 255;
      }
    }
    frames.push({ rgba: canvas.slice(), delay });

    if (disposal === 2) {
      // Restore to background: browsers clear to transparent.
      for (let y = top; y < Math.min(height, top + h); y++) {
        canvas.fill(0, (y * width + left) * 4, (y * width + Math.min(width, left + w)) * 4);
      }
    } else if (disposal === 3 && before) {
      canvas.set(before);
    }
    delay = DEFAULT_DELAY;
    transparent = -1;
    disposal = 0;
  }
  if (!frames.length) throw corrupt();
  return { width, height, frames };
}
