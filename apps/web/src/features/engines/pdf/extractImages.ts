import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib';
import { zlibSync } from 'fflate';
import { loadPdf } from './common';

/**
 * Extract PDF Images: the pictures stored in a PDF, saved as files. JPEG and
 * JPEG 2000 images are copied byte for byte (no quality loss); other images are
 * decoded and saved as PNG, with their transparency when they have it.
 */

export interface ExtractedImage {
  /** 1-based page the image was first found on. */
  page: number;
  ext: 'jpg' | 'jp2' | 'png';
  data: Uint8Array;
  width: number;
  height: number;
}

export interface ExtractResult {
  images: ExtractedImage[];
  /** Images in formats this tool can't decode (fax, JBIG2, unusual colour spaces). */
  skipped: number;
}

// ---------- PNG writing ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 255] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** 8-bit PNG from pixels: 1 channel grey, 2 grey + alpha, 3 RGB, 4 RGBA. */
export function encodePng(pixels: Uint8Array, width: number, height: number, channels: 1 | 2 | 3 | 4): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = { 1: 0, 2: 4, 3: 2, 4: 6 }[channels];
  const row = width * channels;
  const raw = new Uint8Array((row + 1) * height);
  for (let y = 0; y < height; y++) raw.set(pixels.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk('IHDR', header),
    chunk('IDAT', zlibSync(raw, { level: 6 })),
    chunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// ---------- Reading image streams ----------

function filtersOf(dict: PDFDict): string[] {
  const filter = dict.lookup(PDFName.of('Filter'));
  if (filter instanceof PDFName) return [filter.decodeText()];
  if (filter instanceof PDFArray) {
    return filter.asArray().map((f) => (f instanceof PDFName ? f.decodeText() : ''));
  }
  return [];
}

function numberOf(dict: PDFDict, key: string): number {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFNumber ? value.asNumber() : 0;
}

/** The colour space as channels + a palette for indexed images, or null if unsupported. */
interface ColorModel {
  channels: 1 | 3 | 4;
  palette?: { bytes: Uint8Array; base: 1 | 3 | 4; max: number };
}

function colorModel(doc: PDFDocument, space: PDFObject | undefined): ColorModel | null {
  const resolved = space instanceof PDFRef ? doc.context.lookup(space) : space;
  if (resolved instanceof PDFName) {
    const name = resolved.decodeText();
    if (name === 'DeviceGray' || name === 'CalGray' || name === 'G') return { channels: 1 };
    if (name === 'DeviceRGB' || name === 'CalRGB' || name === 'RGB') return { channels: 3 };
    if (name === 'DeviceCMYK' || name === 'CMYK') return { channels: 4 };
    return null;
  }
  if (resolved instanceof PDFArray) {
    const kind = resolved.lookup(0);
    const name = kind instanceof PDFName ? kind.decodeText() : '';
    if (name === 'ICCBased') {
      const stream = resolved.lookup(1);
      const n = stream instanceof PDFStream ? numberOf(stream.dict, 'N') : 0;
      return n === 1 || n === 3 || n === 4 ? { channels: n } : null;
    }
    if (name === 'CalGray') return { channels: 1 };
    if (name === 'CalRGB') return { channels: 3 };
    if (name === 'Indexed' || name === 'I') {
      const base = colorModel(doc, resolved.get(1));
      if (!base || base.palette) return null;
      const max = (resolved.lookup(2) as PDFNumber | undefined)?.asNumber?.() ?? 255;
      const table = resolved.lookup(3);
      let bytes: Uint8Array | null = null;
      if (table instanceof PDFRawStream) bytes = decodePDFRawStream(table).decode();
      else if (table && 'asBytes' in table && typeof table.asBytes === 'function') bytes = table.asBytes() as Uint8Array;
      if (!bytes) return null;
      return { channels: 3, palette: { bytes, base: base.channels, max } };
    }
  }
  return null;
}

/** Unpack 1, 2 or 4-bit samples to one byte each. */
function unpack(data: Uint8Array, width: number, height: number, components: number, bits: number): Uint8Array {
  if (bits === 8) return data;
  const out = new Uint8Array(width * height * components);
  const rowBytes = Math.ceil((width * components * bits) / 8);
  const mask = (1 << bits) - 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width * components; x++) {
      const bit = x * bits;
      const byte = data[y * rowBytes + (bit >> 3)] ?? 0;
      out[y * width * components + x] = (byte >> (8 - bits - (bit & 7))) & mask;
    }
  }
  return out;
}

function cmykToRgb(c: number, m: number, y: number, k: number): [number, number, number] {
  return [255 - Math.min(255, c + k), 255 - Math.min(255, m + k), 255 - Math.min(255, y + k)];
}

/** Decode an image XObject to RGB/grey pixels, or null if its format isn't supported. */
function decodePixels(
  doc: PDFDocument,
  stream: PDFRawStream,
): { pixels: Uint8Array; channels: 1 | 3; width: number; height: number } | null {
  const dict = stream.dict;
  const width = numberOf(dict, 'Width');
  const height = numberOf(dict, 'Height');
  if (!width || !height) return null;
  const isMask = dict.lookup(PDFName.of('ImageMask'))?.toString() === 'true';
  const bits = isMask ? 1 : numberOf(dict, 'BitsPerComponent') || 8;
  if (![1, 2, 4, 8].includes(bits)) return null;
  const model: ColorModel | null = isMask ? { channels: 1 } : colorModel(doc, dict.get(PDFName.of('ColorSpace')));
  if (!model) return null;

  let data: Uint8Array;
  try {
    data = decodePDFRawStream(stream).decode();
  } catch {
    return null;
  }
  const components = model.palette ? 1 : model.channels;
  const samples = unpack(data, width, height, components, bits);
  if (samples.length < width * height * components) return null;
  const count = width * height;

  if (model.palette) {
    const { bytes, base } = model.palette;
    const out = new Uint8Array(count * 3);
    for (let i = 0; i < count; i++) {
      const at = (samples[i] ?? 0) * base;
      if (base === 1) out.fill(bytes[at] ?? 0, i * 3, i * 3 + 3);
      else if (base === 3) out.set(bytes.subarray(at, at + 3), i * 3);
      else out.set(cmykToRgb(bytes[at] ?? 0, bytes[at + 1] ?? 0, bytes[at + 2] ?? 0, bytes[at + 3] ?? 0), i * 3);
    }
    return { pixels: out, channels: 3, width, height };
  }

  if (model.channels === 1) {
    const out = new Uint8Array(count);
    const scale = 255 / ((1 << bits) - 1);
    // /Decode [1 0] (and stencil masks, by default) mean dark and light are swapped.
    const decode = dict.lookup(PDFName.of('Decode'));
    const first = decode instanceof PDFArray ? (decode.lookup(0) as PDFNumber | undefined)?.asNumber?.() : undefined;
    const invert = isMask ? first !== 1 : first === 1;
    for (let i = 0; i < count; i++) {
      const v = Math.round((samples[i] ?? 0) * scale);
      out[i] = invert ? 255 - v : v;
    }
    return { pixels: out, channels: 1, width, height };
  }

  if (bits !== 8) return null;
  if (model.channels === 3) return { pixels: samples.subarray(0, count * 3), channels: 3, width, height };
  const out = new Uint8Array(count * 3);
  for (let i = 0; i < count; i++) {
    const j = i * 4;
    out.set(cmykToRgb(samples[j] ?? 0, samples[j + 1] ?? 0, samples[j + 2] ?? 0, samples[j + 3] ?? 0), i * 3);
  }
  return { pixels: out, channels: 3, width, height };
}

function imageToFile(doc: PDFDocument, stream: PDFRawStream, page: number): ExtractedImage | null {
  const dict = stream.dict;
  const width = numberOf(dict, 'Width');
  const height = numberOf(dict, 'Height');
  const filters = filtersOf(dict);
  const last = filters[filters.length - 1];
  if (last === 'DCTDecode' || last === 'DCT' || last === 'JPXDecode') {
    // Stored as a JPEG / JPEG 2000 file already: copy it as is.
    if (filters.length !== 1) return null;
    return { page, ext: last === 'JPXDecode' ? 'jp2' : 'jpg', data: stream.contents, width, height };
  }
  const decoded = decodePixels(doc, stream);
  if (!decoded) return null;

  // Soft mask: the image's transparency, as a greyscale image of the same size.
  const smask = dict.lookup(PDFName.of('SMask'));
  if (smask instanceof PDFRawStream) {
    const alpha = decodePixels(doc, smask);
    if (alpha && alpha.channels === 1 && alpha.width === decoded.width && alpha.height === decoded.height) {
      const n = decoded.width * decoded.height;
      const c = decoded.channels;
      const out = new Uint8Array(n * (c + 1));
      for (let i = 0; i < n; i++) {
        out.set(decoded.pixels.subarray(i * c, i * c + c), i * (c + 1));
        out[i * (c + 1) + c] = alpha.pixels[i] ?? 255;
      }
      return { page, ext: 'png', data: encodePng(out, decoded.width, decoded.height, c === 1 ? 2 : 4), width, height };
    }
  }
  return { page, ext: 'png', data: encodePng(decoded.pixels, decoded.width, decoded.height, decoded.channels), width, height };
}

/** Every image XObject reachable from each page, nested forms included, each once. */
export async function extractImages(input: ArrayBuffer | Uint8Array, name?: string): Promise<ExtractResult> {
  const doc = await loadPdf(input, name);
  const seen = new Set<string>();
  const images: ExtractedImage[] = [];
  let skipped = 0;

  const walk = (resources: PDFDict | undefined, page: number, depth: number): void => {
    if (!resources || depth > 10) return;
    const xobjects = resources.lookup(PDFName.of('XObject'));
    if (!(xobjects instanceof PDFDict)) return;
    for (const [, value] of xobjects.entries()) {
      const key = value instanceof PDFRef ? value.toString() : '';
      if (key) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      const object = value instanceof PDFRef ? doc.context.lookup(value) : value;
      if (!(object instanceof PDFRawStream)) continue;
      const subtype = object.dict.lookup(PDFName.of('Subtype'));
      if (subtype === PDFName.of('Image')) {
        const file = imageToFile(doc, object, page);
        if (file) images.push(file);
        else skipped++;
      } else if (subtype === PDFName.of('Form')) {
        const inner = object.dict.lookup(PDFName.of('Resources'));
        walk(inner instanceof PDFDict ? inner : undefined, page, depth + 1);
      }
    }
  };

  doc.getPages().forEach((page, i) => walk(page.node.Resources(), i + 1, 0));
  return { images, skipped };
}
