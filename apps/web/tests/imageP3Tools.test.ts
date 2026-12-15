import { describe, it, expect } from 'vitest';
import * as UTIF from 'utif2';
import { checkInputSize, HEADER_BYTES, imageHeaderSize } from '@/features/engines/image/limits';
import { checkTiffImage, checkTiffStructure, TiffStructureError } from '@/features/engines/image/tiff';
import { encodeBmp, encodeGif, isAvif, isHeic, isTiff } from '@/features/engines/image/formats';
import { applyFilters, filterSettings, isIdentity, toneTable } from '@/features/engines/image/filters';
import { captionBlock, cleanCaption, contrastingColor, MAX_CAPTION_CHARS, wrapLines } from '@/features/engines/image/caption';
import { beautifyGeometry, GRADIENTS } from '@/features/engines/image/beautify';
import { averageColor, boxBlur, darken, EXTEND_SIZES, extendSize, placePhoto } from '@/features/engines/image/extend';
import { SOCIAL_PRESETS } from '@/features/engines/image/social';
import { PREVIEWS, LOADERS } from '@/features/engines/groups/image';
import { getToolById, TOOLS } from '@/features/registry/tools';
import { searchTools } from '@/features/registry/search';
import { keepsImageSize } from '@/features/workflows/conversion';
import { EngineError } from '@/features/engines/types';

/** An RGBA buffer filled with one colour. */
function solid(width: number, height: number, rgba: [number, number, number, number]): Uint8ClampedArray<ArrayBuffer> {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return data;
}

/** A TIFF header with one directory holding width and height. */
function tiff(width: number, height: number, littleEndian: boolean, type: 3 | 4): Uint8Array {
  const b = new Uint8Array(8 + 2 + 2 * 12 + 4);
  const v = new DataView(b.buffer);
  b.set(littleEndian ? [0x49, 0x49, 42, 0] : [0x4d, 0x4d, 0, 42]);
  v.setUint32(4, 8, littleEndian);
  v.setUint16(8, 2, littleEndian);
  [256, 257].forEach((tag, n) => {
    const at = 10 + n * 12;
    v.setUint16(at, tag, littleEndian);
    v.setUint16(at + 2, type, littleEndian);
    v.setUint32(at + 4, 1, littleEndian);
    const value = tag === 256 ? width : height;
    if (type === 3) v.setUint16(at + 8, value, littleEndian);
    else v.setUint32(at + 8, value, littleEndian);
  });
  return b;
}

/** An ISO box: 4-byte size, 4-character type, payload. */
function box(type: string, ...payload: Uint8Array[]): Uint8Array {
  const size = 8 + payload.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  out.set([...type].map((c) => c.charCodeAt(0)), 4);
  let at = 8;
  for (const p of payload) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
function ispe(width: number, height: number): Uint8Array {
  const p = new Uint8Array(12);
  new DataView(p.buffer).setUint32(4, width);
  new DataView(p.buffer).setUint32(8, height);
  return box('ispe', p);
}
/** A HEIC/AVIF start: ftyp, then meta > iprp > ipco with the given ispe boxes. */
function heif(brand: string, ...sizes: [number, number][]): Uint8Array {
  const ftyp = box('ftyp', new TextEncoder().encode(`${brand}\0\0\0\0mif1${brand}`));
  const meta = box('meta', new Uint8Array(4), box('hdlr', new Uint8Array(20)), box('iprp', box('ipco', ...sizes.map(([w, h]) => ispe(w, h)))));
  const out = new Uint8Array(ftyp.length + meta.length);
  out.set(ftyp);
  out.set(meta, ftyp.length);
  return out;
}

describe('size guard for TIFF, HEIC and AVIF (#118)', () => {
  it('reads TIFF sizes in both byte orders and both value types', () => {
    expect(imageHeaderSize(tiff(4000, 3000, true, 3))).toEqual({ width: 4000, height: 3000 });
    expect(imageHeaderSize(tiff(70000, 50000, false, 4))).toEqual({ width: 70000, height: 50000 });
    expect(imageHeaderSize(tiff(10, 10, true, 4).slice(0, 12))).toBeNull();
  });

  it('takes the largest ispe of a HEIC or AVIF (the whole grid, not a tile)', () => {
    expect(imageHeaderSize(heif('heic', [512, 512], [4032, 3024], [320, 240]))).toEqual({ width: 4032, height: 3024 });
    expect(imageHeaderSize(heif('avif', [1920, 1080]))).toEqual({ width: 1920, height: 1080 });
    expect(imageHeaderSize(heif('heic'))).toBeNull();
    // A box claiming to be smaller than its header stops the walk.
    const broken = heif('heic', [100, 100]);
    new DataView(broken.buffer).setUint32(0, 3);
    expect(imageHeaderSize(broken)).toBeNull();
  });

  it('refuses decompression bombs before decoding', async () => {
    const bomb = (bytes: Uint8Array, name: string) => new File([bytes as Uint8Array<ArrayBuffer>], name);
    await expect(checkInputSize(bomb(tiff(30000, 30000, true, 4), 'big.tif'))).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    await expect(checkInputSize(bomb(heif('heic', [512, 512], [20000, 20000]), 'big.heic'))).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    });
    await expect(checkInputSize(bomb(heif('avif', [16000, 16000]), 'big.avif'))).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    // HEIC to JPG checks too, before heic2any decodes anything.
    const { heicEngine } = await import('@/features/engines/heicEngine');
    await expect(
      heicEngine.run([bomb(heif('heic', [20000, 20000]), 'big.heic')], {}, 'jpg', { onProgress: () => {} }),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    await expect(checkInputSize(bomb(heif('heic', [4032, 3024]), 'ok.heic'))).resolves.toBeUndefined();
  });
});

describe('Image Converter formats', () => {
  it('knows the new input types by name or MIME type', () => {
    expect(isTiff(new File([], 'scan.TIF'))).toBe(true);
    expect(isTiff(new File([], 'x', { type: 'image/tiff' }))).toBe(true);
    expect(isHeic(new File([], 'IMG_1.HEIC'))).toBe(true);
    expect(isAvif(new File([], 'a.avif'))).toBe(true);
    expect(isTiff(new File([], 'a.png'))).toBe(false);
  });

  it('writes a 24-bit BMP, bottom row first, rows padded to 4 bytes, transparency on white', () => {
    // 3 × 2: top row red, green, transparent; bottom row blue.
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0, ...solid(3, 1, [0, 0, 255, 255])]);
    const bmp = encodeBmp({ width: 3, height: 2, data });
    const v = new DataView(bmp.buffer);
    expect(String.fromCharCode(bmp[0] ?? 0, bmp[1] ?? 0)).toBe('BM');
    expect(v.getUint32(2, true)).toBe(bmp.length);
    expect(v.getInt32(18, true)).toBe(3);
    expect(v.getInt32(22, true)).toBe(2);
    expect(v.getUint16(28, true)).toBe(24);
    const rowBytes = 12; // 9 bytes padded to 12.
    expect(bmp.length).toBe(54 + rowBytes * 2);
    // First stored row is the bottom (blue), in BGR order.
    expect(Array.from(bmp.slice(54, 57))).toEqual([255, 0, 0]);
    // Second stored row is the top: red, green, then white for the transparent pixel.
    expect(Array.from(bmp.slice(66, 75))).toEqual([0, 0, 255, 0, 255, 0, 255, 255, 255]);
    expect(imageHeaderSize(bmp)).toEqual({ width: 3, height: 2 });
  });

  it('writes a still GIF, keeping transparency', async () => {
    const opaque = await encodeGif({ width: 4, height: 4, data: solid(4, 4, [200, 10, 10, 255]) });
    expect(new TextDecoder().decode(opaque.slice(0, 6))).toBe('GIF89a');
    expect(imageHeaderSize(opaque)).toEqual({ width: 4, height: 4 });
    const data = solid(4, 4, [200, 10, 10, 255]);
    data.set([0, 0, 0, 0], 0);
    const clear = await encodeGif({ width: 4, height: 4, data });
    // The graphic control extension (21 F9) has the transparency flag set.
    const gce = clear.findIndex((b, i) => b === 0x21 && clear[i + 1] === 0xf9);
    expect(gce).toBeGreaterThan(0);
    expect((clear[gce + 3] ?? 0) & 1).toBe(1);
  });

  it('accepts a real TIFF and refuses directory loops, huge counts and odd tiles before UTIF reads them', () => {
    const rgba = new Uint8Array(solid(5, 3, [10, 20, 30, 255]));
    const bytes = new Uint8Array(UTIF.encodeImage(rgba, 5, 3));
    expect(() => checkTiffStructure(bytes)).not.toThrow();
    const ifds = UTIF.decode(bytes.buffer);
    UTIF.decodeImage(bytes.buffer, ifds[0] as UTIF.IFD);
    expect(Array.from(UTIF.toRGBA8(ifds[0] as UTIF.IFD).slice(0, 4))).toEqual([10, 20, 30, 255]);
    expect(() => checkTiffImage(ifds[0] as unknown as Record<string, unknown>, 5, 3)).not.toThrow();

    // A directory whose "next" pointer is itself.
    const loop = tiff(10, 10, true, 4);
    new DataView(loop.buffer).setUint32(10 + 2 * 12, 8, true);
    expect(() => checkTiffStructure(loop)).toThrow(TiffStructureError);
    // A LONG field claiming four billion values.
    const huge = tiff(10, 10, true, 4);
    new DataView(huge.buffer).setUint32(10 + 4, 0xffffffff, true);
    expect(() => checkTiffStructure(huge)).toThrow(/more data than the file/);
    // A sub-directory pointer back to the first directory.
    const sub = tiff(10, 10, true, 4);
    const v = new DataView(sub.buffer);
    v.setUint16(10 + 12, 330, true); // Second entry becomes SubIFDs...
    v.setUint32(10 + 12 + 8, 8, true); // ...pointing at directory 8.
    expect(() => checkTiffStructure(sub)).toThrow(TiffStructureError);
    // A 1 × 1 picture with 30000 × 30000 tiles, or 64 bits a sample.
    expect(() => checkTiffImage({ t322: [30000], t323: [30000] }, 1, 1)).toThrow(/tiles/);
    expect(() => checkTiffImage({ t258: [64] }, 1, 1)).toThrow(/bit depth/);
    expect(() => checkTiffImage({ t277: [40] }, 1, 1)).toThrow(/channels/);
    expect(() => checkTiffStructure(new Uint8Array([1, 2, 3, 4]))).toThrow(TiffStructureError);
  });

  it('finds the meta box of a HEIF stored after its picture data', async () => {
    const ftyp = box('ftyp', new TextEncoder().encode('heic\0\0\0\0mif1heic'));
    const mdat = box('mdat', new Uint8Array(HEADER_BYTES + 1000));
    const meta = box('meta', new Uint8Array(4), box('iprp', box('ipco', ispe(20000, 20000))));
    const late = new File([ftyp, mdat, meta] as Uint8Array<ArrayBuffer>[], 'late.heic');
    await expect(checkInputSize(late)).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    const noSize = new File([ftyp, mdat] as Uint8Array<ArrayBuffer>[], 'nosize.heic');
    await expect(checkInputSize(noSize)).rejects.toMatchObject({ code: 'FILE_CORRUPT' });
    // An MP4 isn't a HEIF: left to the decoder.
    const mp4 = new File([box('ftyp', new TextEncoder().encode('isom\0\0\0\0isom'))] as Uint8Array<ArrayBuffer>[], 'x.jpg');
    await expect(checkInputSize(mp4)).resolves.toBeUndefined();
  });

  it('counts a GIF frame bigger than its screen', () => {
    // 1 × 1 screen, no colour table, then a 60000 × 60000 frame.
    const gif = new Uint8Array([...'GIF89a'].map((c) => c.charCodeAt(0)).concat([1, 0, 1, 0, 0, 0, 0, 0x2c, 0, 0, 0, 0, 0x60, 0xea, 0x60, 0xea, 0]));
    expect(imageHeaderSize(gif)).toEqual({ width: 60000, height: 60000 });
  });

  it('lists the new formats on the Image Converter', () => {
    const tool = getToolById('image-convert');
    expect(tool?.outputs.map((o) => o.value)).toEqual(['webp', 'png', 'jpg', 'avif', 'gif', 'bmp']);
    for (const ext of ['gif', 'bmp', 'tif', 'tiff', 'heic', 'heif', 'avif']) expect(tool?.inputs.extensions).toContain(ext);
  });
});

describe('Photo filters', () => {
  it('leaves pixels alone at the defaults', () => {
    const s = filterSettings({});
    expect(isIdentity(s)).toBe(true);
    expect(Array.from(toneTable(0, 0).slice(0, 4))).toEqual([0, 1, 2, 3]);
    const data = solid(2, 2, [12, 34, 56, 200]);
    applyFilters(data, s);
    expect(Array.from(data.slice(0, 4))).toEqual([12, 34, 56, 200]);
  });

  it('clamps settings and ignores unknown effects', () => {
    expect(filterSettings({ effect: 'blur', brightness: 500, contrast: -999, saturation: 'x' })).toEqual({
      effect: 'none',
      brightness: 100,
      contrast: -100,
      saturation: 0,
    });
  });

  it('applies brightness, contrast, saturation and the effects', () => {
    const run = (options: Record<string, string | number>, rgba: [number, number, number, number]) => {
      const data = solid(1, 1, rgba);
      applyFilters(data, filterSettings(options));
      return Array.from(data);
    };
    expect(run({ brightness: -100 }, [200, 100, 50, 255])).toEqual([0, 0, 0, 255]);
    expect(run({ brightness: 100 }, [100, 50, 20, 255])).toEqual([200, 100, 40, 255]);
    expect(run({ contrast: -100 }, [250, 10, 128, 255])).toEqual([128, 128, 128, 255]);
    const gray = run({ saturation: -100 }, [255, 0, 0, 255]);
    expect(gray[0]).toBe(gray[1]);
    expect(gray[1]).toBe(gray[2]);
    expect(run({ effect: 'grayscale' }, [255, 0, 0, 255])).toEqual([54, 54, 54, 255]);
    expect(run({ effect: 'invert' }, [255, 0, 100, 128])).toEqual([0, 255, 155, 128]);
    const sepia = run({ effect: 'sepia' }, [100, 100, 100, 255]);
    expect(sepia[0]).toBeGreaterThan(sepia[1] ?? 0);
    expect(sepia[1]).toBeGreaterThan(sepia[2] ?? 0);
  });
});

describe('Add text to image', () => {
  it('cleans the text: no control or bidi characters, one space, a length limit', () => {
    expect(cleanCaption('  Hello\n\tworld  ')).toBe('Hello world');
    expect(cleanCaption('abc‮gnp.exe')).toBe('abc gnp.exe');
    expect(cleanCaption('a\u0000b')).toBe('a b');
    expect(cleanCaption('👨‍👩‍👧 family')).toBe('👨‍👩‍👧 family');
    expect([...cleanCaption('x'.repeat(1000))]).toHaveLength(MAX_CAPTION_CHARS);
  });

  it('wraps words onto lines and breaks words too long for a line', () => {
    const measure = (s: string) => s.length * 10;
    expect(wrapLines('one two three four', 90, measure)).toEqual(['one two', 'three', 'four']);
    expect(wrapLines('abcdefghij', 40, measure)).toEqual(['abcd', 'efgh', 'ij']);
    expect(wrapLines('hi', 100, measure)).toEqual(['hi']);
  });

  it('places the block in the chosen spot', () => {
    expect(captionBlock(1000, 500, 200, 50, 'bottom', 20)).toEqual({ x: 400, y: 430, align: 'center' });
    expect(captionBlock(1000, 500, 200, 50, 'top-left', 20)).toEqual({ x: 20, y: 20, align: 'left' });
    expect(captionBlock(1000, 500, 200, 50, 'bottom-right', 20)).toEqual({ x: 780, y: 430, align: 'right' });
    expect(captionBlock(1000, 500, 200, 50, 'center', 20)).toEqual({ x: 400, y: 225, align: 'center' });
  });

  it('outlines light text in black and dark text in white', () => {
    expect(contrastingColor('#ffffff')).toBe('#000000');
    expect(contrastingColor('#facc15')).toBe('#000000');
    expect(contrastingColor('#000000')).toBe('#ffffff');
  });
});

describe('Screenshot beautifier', () => {
  it('adds padding, a title bar and a shadow in proportion to the screenshot', () => {
    const geo = beautifyGeometry(1000, 600, 10, 5, 'dark', 'soft');
    expect(geo.width).toBe(1200);
    expect(geo.titleBar).toBe(27);
    expect(geo.height).toBe(600 + 27 + 200);
    expect(geo.window).toEqual({ x: 100, y: 100, w: 1000, h: 627 });
    expect(geo.radius).toBe(30);
    expect(geo.shadowBlur).toBe(25);
    const plain = beautifyGeometry(1000, 600, 0, 0, 'none', 'none');
    expect(plain).toMatchObject({ width: 1000, height: 600, titleBar: 0, radius: 0, shadowBlur: 0 });
    // Out-of-range settings are clamped.
    expect(beautifyGeometry(100, 100, 500, 500, 'none', 'none')).toMatchObject({ width: 160, radius: 20 });
    expect(() => beautifyGeometry(0, 10, 0, 0, 'none', 'none')).toThrow(EngineError);
    // A setting that isn't a number counts as 0 rather than making an empty picture.
    expect(beautifyGeometry(100, 100, Number.NaN, Number.NaN, 'none', 'none')).toMatchObject({ width: 100, radius: 0 });
    expect(Object.keys(GRADIENTS).length).toBeGreaterThan(3);
  });
});

describe('Image extender (#120)', () => {
  it('uses the social resizer presets and custom ratios', () => {
    for (const [size, preset] of Object.entries(EXTEND_SIZES)) {
      const p = SOCIAL_PRESETS.find((s) => s.id === preset);
      expect(extendSize({ size })).toEqual({ width: p?.width, height: p?.height });
    }
    expect(extendSize({ size: 'story' })).toEqual({ width: 1080, height: 1920 });
    expect(extendSize({ size: 'portrait' })).toEqual({ width: 1080, height: 1350 });
    expect(extendSize({ size: 'custom', ratioWidth: 3, ratioHeight: 2 })).toEqual({ width: 1620, height: 1080 });
    expect(extendSize({ size: 'custom', ratioWidth: 9, ratioHeight: 16 })).toEqual({ width: 1080, height: 1920 });
    // An extreme ratio is scaled down to the 16,384-pixel side limit.
    const long = extendSize({ size: 'custom', ratioWidth: 100, ratioHeight: 1 });
    expect(long.width).toBeLessThanOrEqual(16_384);
    expect(() => extendSize({ size: 'custom', ratioWidth: 0, ratioHeight: 2 })).toThrow(EngineError);
    expect(() => extendSize({ size: 'custom', ratioWidth: 101, ratioHeight: 2 })).toThrow(EngineError);
  });

  it('places the whole photo at the top, centre or bottom', () => {
    // A 4:3 photo in a Story frame: full width, 810 high.
    expect(placePhoto(4000, 3000, 1080, 1920, 'center')).toEqual({ x: 0, y: 555, w: 1080, h: 810 });
    expect(placePhoto(4000, 3000, 1080, 1920, 'start')).toEqual({ x: 0, y: 0, w: 1080, h: 810 });
    expect(placePhoto(4000, 3000, 1080, 1920, 'end')).toEqual({ x: 0, y: 1110, w: 1080, h: 810 });
    // A tall photo in a square: space on the left and right.
    expect(placePhoto(1000, 2000, 1080, 1080, 'end')).toEqual({ x: 540, y: 0, w: 540, h: 1080 });
  });

  it('blurs without changing a flat colour and spreads an edge', () => {
    const flat = solid(8, 8, [40, 80, 120, 255]);
    boxBlur(flat, 8, 8, 2);
    expect(Array.from(flat.slice(0, 4))).toEqual([40, 80, 120, 255]);
    // Left half black, right half white: the middle becomes grey.
    const data = new Uint8ClampedArray(8 * 1 * 4);
    for (let x = 0; x < 8; x++) data.set(x < 4 ? [0, 0, 0, 255] : [255, 255, 255, 255], x * 4);
    boxBlur(data, 8, 1, 1);
    expect(data[3 * 4]).toBeGreaterThan(0);
    expect(data[4 * 4]).toBeLessThan(255);
  });

  it('averages edge colours, ignoring transparent pixels', () => {
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255, 0, 255, 0, 0]);
    expect(averageColor(data)).toEqual([128, 0, 128]);
    expect(averageColor(new Uint8ClampedArray([1, 2, 3, 0]))).toEqual([255, 255, 255]);
    expect(darken([100, 200, 50], 0.5)).toBe('rgb(50, 100, 25)');
  });
});

describe('registry for the P3 image tools', () => {
  const ids = ['photo-filters', 'image-caption', 'screenshot-beautifier', 'image-extender'];

  it('registers each tool with an engine loader and a live preview', () => {
    for (const id of ids) {
      const tool = getToolById(id);
      expect(tool, id).toBeDefined();
      expect(LOADERS[tool?.engine.id ?? '']).toBeTypeOf('function');
      expect(PREVIEWS[id]).toBeTypeOf('function');
    }
    for (const id of Object.keys(PREVIEWS)) expect(TOOLS.some((t) => t.id === id)).toBe(true);
  });

  it('finds the tools by what people type', () => {
    const top = (q: string) => searchTools(TOOLS, q)[0]?.id;
    expect(top('photo filters')).toBe('photo-filters');
    expect(top('sepia')).toBe('photo-filters');
    expect(top('add text to image')).toBe('image-caption');
    expect(top('screenshot beautifier')).toBe('screenshot-beautifier');
    expect(top('instagram story blur background')).toBe('image-extender');
  });

  it('chains: filters and captions keep the picture size', () => {
    expect(keepsImageSize({ toolId: 'photo-filters', format: 'jpg', options: {} })).toBe(true);
    expect(keepsImageSize({ toolId: 'image-caption', format: 'jpg', options: {} })).toBe(true);
    expect(keepsImageSize({ toolId: 'image-extender', format: 'jpg', options: {} })).toBe(false);
  });
});
