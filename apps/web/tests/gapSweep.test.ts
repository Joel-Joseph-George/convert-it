import { describe, expect, it } from 'vitest';
import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import { decodeGif } from '@/features/engines/media/gifDecode';
import { gifWindow } from '@/features/engines/gifEncoder';
import { sameFormat } from '@/features/engines/imageEngine';
import { videoSizeFilter } from '@/features/engines/ffmpegEngine';
import { getToolById as getTool } from '@/features/registry/tools';

/** A 4×2 RGBA picture of one colour. */
function solid(r: number, g: number, b: number): Uint8Array {
  const px = new Uint8Array(4 * 2 * 4);
  for (let i = 0; i < 8; i++) px.set([r, g, b, 255], i * 4);
  return px;
}

function twoFrameGif(): Uint8Array {
  const gif = GIFEncoder();
  for (const [px, delay] of [
    [solid(255, 0, 0), 200],
    [solid(0, 0, 255), 500],
  ] as const) {
    const palette = quantize(px, 16);
    gif.writeFrame(applyPalette(px, palette), 4, 2, { palette, delay });
  }
  gif.finish();
  return gif.bytes();
}

describe('decodeGif', () => {
  it('reads every frame with its colours and delay', () => {
    const out = decodeGif(twoFrameGif());
    expect(out.width).toBe(4);
    expect(out.height).toBe(2);
    expect(out.frames).toHaveLength(2);
    expect(Array.from(out.frames[0]?.rgba.subarray(0, 4) ?? [])).toEqual([255, 0, 0, 255]);
    expect(Array.from(out.frames[1]?.rgba.subarray(28, 32) ?? [])).toEqual([0, 0, 255, 255]);
    expect(out.frames[0]?.delay).toBeCloseTo(0.2);
    expect(out.frames[1]?.delay).toBeCloseTo(0.5);
  });

  it('decodes a busy 96×80 picture exactly (long LZW codes)', () => {
    const w = 96;
    const h = 80;
    const px = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const x = i % w;
      const y = Math.floor(i / w);
      px.set([(x * 37 + y * 11) & 255, (x * y) & 255, (x ^ y) * 3 & 255, 255], i * 4);
    }
    const palette = quantize(px, 256);
    const index = applyPalette(px, palette);
    const gif = GIFEncoder();
    gif.writeFrame(index, w, h, { palette });
    gif.finish();
    const out = decodeGif(gif.bytes());
    const rgba = out.frames[0]?.rgba ?? new Uint8ClampedArray();
    for (let i = 0; i < w * h; i++) {
      const c = palette[index[i] ?? 0] ?? [0, 0, 0];
      if (rgba[i * 4] !== c[0] || rgba[i * 4 + 1] !== c[1] || rgba[i * 4 + 2] !== c[2]) {
        throw new Error(`pixel ${i} differs`);
      }
    }
  });

  it('refuses a file that is not a GIF', () => {
    expect(() => decodeGif(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0]))).toThrow(/not a GIF/);
  });

  it('refuses a GIF cut off in its header', () => {
    expect(() => decodeGif(twoFrameGif().subarray(0, 9))).toThrow();
  });
});

describe('gifWindow', () => {
  it('uses the whole clip by default', () => {
    expect(gifWindow(0, 10, 0, 0, 'a.mp4')).toEqual({ start: 0, duration: 10 });
  });
  it('starts later and stops after the length', () => {
    expect(gifWindow(0.5, 10, 2, 3, 'a.mp4')).toEqual({ start: 2.5, duration: 3 });
  });
  it('stops at the end of the clip', () => {
    expect(gifWindow(0, 10, 8, 5, 'a.mp4')).toEqual({ start: 8, duration: 2 });
  });
  it('refuses a start past the end', () => {
    expect(() => gifWindow(0, 4, 6, 0, 'a.mp4')).toThrow(/only 4 seconds long/);
  });
});

describe('sameFormat', () => {
  it('keeps formats browsers can write', () => {
    expect(sameFormat('a.webp')).toBe('webp');
    expect(sameFormat('a.JPEG')).toBe('jpeg');
    expect(sameFormat('a.gif')).toBe('gif');
  });
  it('saves HEIC as JPG and TIFF as PNG', () => {
    expect(sameFormat('IMG_1.HEIC')).toBe('jpg');
    expect(sameFormat('scan.tif')).toBe('png');
    expect(sameFormat('noext')).toBe('png');
  });
});

describe('videoSizeFilter', () => {
  it('only evens out the size with no cap', () => {
    expect(videoSizeFilter(null)).toBe('scale=trunc(iw/2)*2:trunc(ih/2)*2');
  });
  it('caps the shorter side', () => {
    expect(videoSizeFilter(720)).toContain('min(ih,720)');
    expect(videoSizeFilter(720)).toContain('min(iw,720)');
  });
});

describe('gap sweep registry changes', () => {
  it('opens more formats', () => {
    expect(getTool('image-compress')?.inputs.extensions).toEqual(expect.arrayContaining(['heic', 'avif', 'tiff']));
    expect(getTool('image-resize')?.inputs.extensions).toEqual(expect.arrayContaining(['heic', 'bmp', 'tiff']));
    // An animated GIF would lose all but its first frame here.
    for (const id of ['image-compress', 'image-resize']) expect(getTool(id)?.inputs.extensions).not.toContain('gif');
    expect(getTool('video-convert')?.inputs.extensions).toEqual(expect.arrayContaining(['wmv', 'flv', '3gp', 'mpg']));
    expect(getTool('video-to-audio')?.inputs.extensions).toEqual(expect.arrayContaining(['avi', 'wmv', 'flv']));
    expect(getTool('video-to-gif')?.inputs.extensions).toContain('mkv');
    expect(getTool('video-frames')?.inputs.extensions).toContain('gif');
    expect(getTool('svg-to-png')?.outputs.map((o) => o.value)).toContain('jpg');
  });
  it('adds video resolution and GIF trim options', () => {
    expect(getTool('video-convert')?.options.find((o) => o.id === 'resolution')).toBeTruthy();
    const gif = getTool('video-to-gif')?.options.map((o) => o.id);
    expect(gif).toEqual(expect.arrayContaining(['start', 'length']));
  });
});

describe('format pages', () => {
  it('each pair opens a tool that reads the input and writes the output', async () => {
    const { FORMAT_PAIRS } = await import('@/features/seo/formatPairs');
    expect(FORMAT_PAIRS.length).toBeGreaterThanOrEqual(40);
    for (const pair of FORMAT_PAIRS) {
      const tool = getTool(pair.toolId);
      expect(tool, pair.slug).toBeTruthy();
      expect(tool?.inputs.extensions, pair.slug).toContain(pair.from);
      expect(tool?.outputs.map((o) => o.value), pair.slug).toContain(pair.target);
    }
  });

  it('has unique slugs that never clash with a tool page', async () => {
    const { FORMAT_PAIRS } = await import('@/features/seo/formatPairs');
    const { TOOLS } = await import('@/features/registry/tools');
    const slugs = FORMAT_PAIRS.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const ids = new Set(TOOLS.map((t) => t.id));
    expect(slugs.filter((s) => ids.has(s))).toEqual([]);
  });

  it('gets a static page and a sitemap entry each', async () => {
    const { pageMetas, sitemapXml } = await import('@/features/seo/toolPages');
    const { TOOLS, TOOL_REDIRECTS } = await import('@/features/registry/tools');
    const pages = pageMetas(TOOLS, TOOL_REDIRECTS);
    const page = pages.find((p) => p.path === '/convert/png-to-webp');
    expect(page?.title).toBe('PNG to WebP — free converter, no upload | ConvertIt');
    expect(page?.description).toMatch(/^Convert PNG images to WebP right here in your browser/);
    expect(sitemapXml(pages, 'https://convert-it.site')).toContain('<loc>https://convert-it.site/convert/mp4-to-mp3</loc>');
  });
});
