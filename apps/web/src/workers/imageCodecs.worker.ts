/// <reference lib="webworker" />
import { checkTiffImage, checkTiffStructure, TiffStructureError } from '@/features/engines/image/tiff';

/**
 * Image codecs the browser lacks, off the main thread: AVIF encoding and
 * decoding with @jsquash/avif (libavif), and TIFF decoding with utif2. Each
 * call gets its own worker, which the page ends afterwards, so a slow or
 * hostile file can be stopped and the codecs' memory is given back.
 */

export type CodecRequest =
  | { op: 'encode-avif'; width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer>; quality: number }
  | { op: 'decode-avif'; bytes: ArrayBuffer; maxPixels: number }
  | { op: 'decode-tiff'; bytes: ArrayBuffer; maxPixels: number };
export type CodecReply =
  | { bytes: ArrayBuffer }
  | { width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer> }
  | { error: string; code?: 'FILE_TOO_LARGE' | 'FILE_CORRUPT' };

function tooLarge(width: number, height: number): CodecReply {
  return { error: `${width} × ${height} pixels`, code: 'FILE_TOO_LARGE' };
}

async function decodeTiff(bytes: ArrayBuffer, maxPixels: number): Promise<CodecReply> {
  const data = new Uint8Array(bytes);
  checkTiffStructure(data);
  // utif2 is CommonJS: bundlers may put its exports on `default`.
  const mod = await import('utif2');
  const UTIF = (mod as unknown as { default?: typeof mod }).default ?? mod;
  // No MakerNote parsing: checkTiffStructure doesn't walk camera maker notes.
  const decode = UTIF.decode as unknown as (b: ArrayBuffer, prm: { parseMN: boolean; debug: boolean }) => ReturnType<typeof UTIF.decode>;
  const ifds = decode(bytes, { parseMN: false, debug: false });
  // Skip thumbnails (NewSubfileType 1) when a full picture follows.
  const ifd = ifds.find((d) => !(Array.isArray(d.t254) && d.t254[0] === 1)) ?? ifds[0];
  if (!ifd) return { error: 'There is no picture in it.', code: 'FILE_CORRUPT' };
  const width = Number(Array.isArray(ifd.t256) ? ifd.t256[0] : 0);
  const height = Number(Array.isArray(ifd.t257) ? ifd.t257[0] : 0);
  if (!(width > 0 && height > 0)) return { error: 'It has no picture size.', code: 'FILE_CORRUPT' };
  if (width * height > maxPixels) return tooLarge(width, height);
  checkTiffImage(ifd, width, height);
  UTIF.decodeImage(bytes, ifd);
  const rgba = UTIF.toRGBA8(ifd);
  if (rgba.length < width * height * 4) return { error: 'Its colour format is not supported.', code: 'FILE_CORRUPT' };
  const out = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, width * height * 4);
  return { width, height, rgba: out };
}

async function handle(data: CodecRequest): Promise<{ reply: CodecReply; transfer: Transferable[] }> {
  if (data.op === 'encode-avif') {
    const { default: encode } = await import('@jsquash/avif/encode');
    const image = new ImageData(data.rgba, data.width, data.height);
    // Speed 8 of 10: a little bigger than the default 6, several times faster.
    const bytes = await encode(image, { quality: data.quality, speed: 8 });
    return { reply: { bytes }, transfer: [bytes] };
  }
  if (data.op === 'decode-avif') {
    const { default: decode } = await import('@jsquash/avif/decode');
    const image = await decode(data.bytes);
    if (!image) return { reply: { error: 'It is not an AVIF image.', code: 'FILE_CORRUPT' }, transfer: [] };
    if (image.width * image.height > data.maxPixels) return { reply: tooLarge(image.width, image.height), transfer: [] };
    const rgba = new Uint8ClampedArray(image.data.buffer as ArrayBuffer, image.data.byteOffset, image.data.length);
    return { reply: { width: image.width, height: image.height, rgba }, transfer: [rgba.buffer] };
  }
  const reply = await decodeTiff(data.bytes, data.maxPixels);
  return { reply, transfer: 'rgba' in reply ? [reply.rgba.buffer] : [] };
}

self.onmessage = async ({ data }: MessageEvent<CodecRequest>) => {
  try {
    const { reply, transfer } = await handle(data);
    self.postMessage(reply, transfer);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({ error: message, code: err instanceof TiffStructureError ? 'FILE_CORRUPT' : undefined } satisfies CodecReply);
  }
};
