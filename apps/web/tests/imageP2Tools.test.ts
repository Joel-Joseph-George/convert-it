import { describe, it, expect } from 'vitest';
import {
  checkInputSize,
  checkOutputSize,
  fitScale,
  imageHeaderSize,
  MAX_OUTPUT_PIXELS,
  MAX_OUTPUT_SIDE,
} from '@/features/engines/image/limits';
import {
  describeResize,
  pairedSide,
  readResizeSettings,
  resizeProblem,
  resizeTarget,
} from '@/features/engines/image/resize';
import { detectBorderColor, removeSolidBackground, thresholds } from '@/features/engines/image/solidBackground';
import { scaleLayout, stitchLayout, stitchEngine } from '@/features/engines/image/stitch';
import { splitGrid, splitLengths, splitRects } from '@/features/engines/image/split';
import { frameGeometry, frameEngine } from '@/features/engines/image/frame';
import { gifDelay, gifFrameSize, gifRepeat, gifMakerEngine, MAX_GIF_FRAMES } from '@/features/engines/image/gifMaker';
import { containRect, coverRect, SOCIAL_PRESETS, socialEngine } from '@/features/engines/image/social';
import { medianCut, paletteCss, samplePixels, textColorOn, toHex } from '@/features/engines/image/palette';
import { describeDiff, diffImages, pixelDifference } from '@/features/engines/image/compare';
import { chosenColor, hexToRgb } from '@/features/engines/image/canvas';
import { altFromName, cssSnippet, escapeAttribute, imageMime, imgSnippet, imageToBase64 } from '@/tools/instant/imageToBase64';
import { optimizeSvg, previewOf, savedPercent, svgoConfig, svgOptimizer } from '@/tools/instant/svgOptimizer';
import { combinesFiles, keepsImageSize, stepProblem } from '@/features/workflows/conversion';
import { getToolById } from '@/features/registry/tools';
import { searchTools } from '@/features/registry/search';
import { TOOLS } from '@/features/registry/tools';
import { EngineError } from '@/features/engines/types';

const ctx = { onProgress: () => undefined };

/** An RGBA buffer filled with one colour. */
function solid(width: number, height: number, rgba: [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return data;
}
const px = (data: Uint8ClampedArray, width: number, x: number, y: number) => Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4));

describe('image limits', () => {
  const png = (w: number, h: number) => {
    const b = new Uint8Array(33);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(b.buffer).setUint32(16, w);
    new DataView(b.buffer).setUint32(20, h);
    return b;
  };

  it('reads PNG, GIF, BMP, WebP and JPEG header sizes', () => {
    expect(imageHeaderSize(png(1920, 1080))).toEqual({ width: 1920, height: 1080 });
    const gif = new Uint8Array([...'GIF89a'].map((c) => c.charCodeAt(0)).concat([0x40, 0x01, 0xf0, 0x00]));
    expect(imageHeaderSize(gif)).toEqual({ width: 320, height: 240 });
    const bmp = new Uint8Array(30);
    bmp.set([0x42, 0x4d]);
    new DataView(bmp.buffer).setInt32(18, 800, true);
    new DataView(bmp.buffer).setInt32(22, -600, true); // Top-down BMPs store a negative height.
    expect(imageHeaderSize(bmp)).toEqual({ width: 800, height: 600 });
    const vp8x = new Uint8Array(30);
    vp8x.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
    vp8x.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8);
    vp8x.set([0x3f, 0x9c, 0x00], 24); // 40000 - 1
    vp8x.set([0x1f, 0x4e, 0x00], 27); // 20000 - 1
    expect(imageHeaderSize(vp8x)).toEqual({ width: 40000, height: 20000 });
    // JPEG: APP0 then SOF0 with height 300, width 400.
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x01, 0x2c, 0x01, 0x90, 3, 0, 0, 0, 0, 0, 0]);
    expect(imageHeaderSize(jpeg)).toEqual({ width: 400, height: 300 });
  });

  it('returns null for unknown or cut-off headers', () => {
    expect(imageHeaderSize(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(imageHeaderSize(png(1, 1).slice(0, 20))).toBeNull();
    expect(imageHeaderSize(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(imageHeaderSize(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 0, 0, 0, 0, 0, 0]))).toBeNull();
  });

  it('refuses decompression bombs before decoding, and lets normal photos through', async () => {
    const bomb = new File([png(65535, 65535)], 'bomb.png', { type: 'image/png' });
    await expect(checkInputSize(bomb)).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
    await expect(checkInputSize(new File([png(8000, 6000)], 'photo.png'))).resolves.toBeUndefined();
    await expect(checkInputSize(new File(['not an image'], 'x.png'))).resolves.toBeUndefined();
  });

  it('scales outputs into the limits and refuses typed sizes that are too big', () => {
    expect(fitScale(1000, 1000)).toBe(1);
    expect(fitScale(MAX_OUTPUT_SIDE * 2, 100)).toBeCloseTo(0.5);
    const k = fitScale(10_000, 10_000);
    expect(10_000 * k * 10_000 * k).toBeLessThanOrEqual(MAX_OUTPUT_PIXELS + 1);
    expect(fitScale(0, 100)).toBe(1);
    expect(() => checkOutputSize(16_384, 2000)).not.toThrow();
    expect(() => checkOutputSize(16_385, 10)).toThrow(EngineError);
    expect(() => checkOutputSize(10_000, 10_000)).toThrow(/40 megapixels/);
  });
});

describe('Resize Image: percentage and pixels (#102)', () => {
  it('reads old presets (percentage only) as percentage mode with the lock on', () => {
    expect(readResizeSettings({ percentage: 75 })).toEqual({
      mode: 'percentage',
      percentage: 75,
      width: 0,
      height: 0,
      lockAspect: true,
      anchor: 'width',
    });
  });

  it('pairs the other side from the aspect ratio', () => {
    expect(pairedSide('width', 600, 1200 / 800)).toBe(400);
    expect(pairedSide('height', 400, 1200 / 800)).toBe(600);
    expect(pairedSide('width', 1, 1000)).toBe(1); // Never 0.
    expect(pairedSide('width', 0, 1.5)).toBe(0);
    expect(pairedSide('width', 100, 0)).toBe(0);
  });

  it('locked: every image gets the typed width (or height) and keeps its own shape', () => {
    const byWidth = readResizeSettings({ mode: 'pixels', width: 600, height: 400, lockAspect: true, anchor: 'width' });
    expect(resizeTarget(1200, 800, byWidth)).toEqual({ width: 600, height: 400 });
    expect(resizeTarget(600, 900, byWidth)).toEqual({ width: 600, height: 900 });
    const byHeight = readResizeSettings({ mode: 'pixels', width: 1, height: 300, lockAspect: true, anchor: 'height' });
    expect(resizeTarget(1200, 800, byHeight)).toEqual({ width: 450, height: 300 });
    expect(resizeTarget(600, 900, byHeight)).toEqual({ width: 200, height: 300 });
  });

  it('unlocked: every image is resized to exactly width × height', () => {
    const exact = readResizeSettings({ mode: 'pixels', width: 512, height: 512, lockAspect: false });
    expect(resizeTarget(1200, 800, exact)).toEqual({ width: 512, height: 512 });
    expect(resizeTarget(10, 4000, exact)).toEqual({ width: 512, height: 512 });
  });

  it('percentage mode scales both sides and never makes a 0-pixel image', () => {
    const half = readResizeSettings({ mode: 'percentage', percentage: 50 });
    expect(resizeTarget(1201, 801, half)).toEqual({ width: 601, height: 401 });
    expect(resizeTarget(1, 1, readResizeSettings({ percentage: 10 }))).toEqual({ width: 1, height: 1 });
    expect(describeResize(1200, 800, half)).toBe('1200 × 800 px → 600 × 400 px');
  });

  it('rejects 0, negatives, empty, decimals, non-numbers and huge sizes', () => {
    const pixels = (extra: Record<string, string | number | boolean>) => resizeProblem({ mode: 'pixels', width: 800, height: 600, lockAspect: false, ...extra });
    expect(pixels({})).toBeNull();
    expect(pixels({ width: 0 })).toMatch(/Enter a width/);
    expect(pixels({ height: -5 })).toMatch(/Height must be more than 0/);
    expect(pixels({ width: 12.5 })).toMatch(/whole number/);
    expect(pixels({ width: Number('abc') })).toMatch(/Enter a width/);
    expect(pixels({ width: '' })).toMatch(/Enter a width/);
    expect(pixels({ width: 20_000 })).toMatch(/at most 16,384/);
    expect(pixels({ width: 10_000, height: 10_000 })).toMatch(/40 megapixels/);
    // Locked: only the side that is kept matters.
    expect(resizeProblem({ mode: 'pixels', width: 800, height: 0, lockAspect: true, anchor: 'width' })).toBeNull();
    expect(resizeProblem({ mode: 'pixels', width: 800, height: 0, lockAspect: true, anchor: 'height' })).toMatch(/Enter a height/);
    expect(resizeProblem({ mode: 'percentage', percentage: 0 })).toMatch(/above 0%/);
    expect(resizeProblem({ mode: 'percentage', percentage: 50 })).toBeNull();
  });

  it('blocks the Convert button through the step check, for the first step and chained steps alike', () => {
    expect(stepProblem({ toolId: 'image-resize', format: 'png', options: { mode: 'pixels', width: 0, lockAspect: true } })).toMatch(/width/);
    expect(stepProblem({ toolId: 'image-resize', format: 'png', options: { mode: 'percentage', percentage: 50 } })).toBeNull();
    expect(stepProblem({ toolId: 'image-convert', format: 'png', options: {} })).toBeNull();
  });

  it('keeps mode, width, height and the lock as registry options, so presets and history save them', () => {
    const ids = getToolById('image-resize')?.options.map((o) => o.id);
    expect(ids).toEqual(expect.arrayContaining(['mode', 'percentage', 'width', 'height', 'lockAspect', 'anchor']));
    const defaults = Object.fromEntries(getToolById('image-resize')?.options.map((o) => [o.id, o.default]) ?? []);
    expect(defaults).toMatchObject({ mode: 'percentage', percentage: 50, lockAspect: true });
  });
});

describe('Remove white background', () => {
  it('detects the most common border colour', () => {
    const data = solid(10, 10, [250, 250, 250, 255]);
    data.set([0, 0, 0, 255], 0); // One odd corner pixel.
    expect(detectBorderColor(data, 10, 10)).toEqual([250, 250, 250]);
    expect(detectBorderColor(solid(4, 4, [0, 0, 0, 0]), 4, 4)).toEqual([255, 255, 255]); // Fully transparent: white.
  });

  it('turns tolerance and softness into RGB distances', () => {
    expect(thresholds(0, 0)).toEqual({ hard: 0, soft: 0 });
    expect(thresholds(200, -5).hard).toBeCloseTo(thresholds(100, 0).hard);
    expect(thresholds(100, 100).soft).toBeGreaterThan(0);
  });

  it('removes edge-connected background but keeps white enclosed by the picture', () => {
    // 7×7 white, a black ring at 1..5 with white inside at 3,3.
    const w = 7;
    const data = solid(w, w, [255, 255, 255, 255]);
    for (let y = 1; y <= 5; y++) for (let x = 1; x <= 5; x++) if (x === 1 || x === 5 || y === 1 || y === 5) data.set([0, 0, 0, 255], (y * w + x) * 4);
    const copy = data.slice();
    const changed = removeSolidBackground(data, w, w, { color: [255, 255, 255], tolerance: 10, softness: 0, edgesOnly: true });
    expect(changed).toBe(24); // The outer ring of white.
    expect(px(data, w, 0, 0)[3]).toBe(0);
    expect(px(data, w, 3, 3)).toEqual([255, 255, 255, 255]); // Enclosed white stays.
    expect(px(data, w, 1, 1)).toEqual([0, 0, 0, 255]);
    // Without the edges-only rule, enclosed white goes too.
    removeSolidBackground(copy, w, w, { color: [255, 255, 255], tolerance: 10, softness: 0, edgesOnly: false });
    expect(px(copy, w, 3, 3)[3]).toBe(0);
  });

  it('softens edges and takes the background tint out of soft pixels', () => {
    const data = solid(3, 1, [255, 255, 255, 255]);
    data.set([215, 215, 215, 255], 4); // Light grey: between the hard and soft limits.
    data.set([0, 0, 0, 255], 8);
    removeSolidBackground(data, 3, 1, { color: [255, 255, 255], tolerance: 5, softness: 100, edgesOnly: false });
    const [r, , , a] = px(data, 3, 1, 0);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(255);
    expect(r).toBeLessThan(215); // Darker once the white share is removed.
    expect(px(data, 3, 2, 0)).toEqual([0, 0, 0, 255]);
  });

  it('with tolerance 0 removes only the exact colour', () => {
    const data = solid(2, 1, [255, 255, 255, 255]);
    data.set([254, 255, 255, 255], 4);
    removeSolidBackground(data, 2, 1, { color: [255, 255, 255], tolerance: 0, softness: 0, edgesOnly: false });
    expect(px(data, 2, 0, 0)[3]).toBe(0);
    expect(px(data, 2, 1, 0)[3]).toBe(255);
  });
});

describe('Stitch images', () => {
  const sizes = [
    { width: 400, height: 200 },
    { width: 200, height: 200 },
  ];

  it('stacks images at the smallest width, with a gap', () => {
    const layout = stitchLayout(sizes, { direction: 'vertical', columns: 1, gapPct: 10, match: true, align: 'center' });
    expect(layout.rects).toEqual([
      { x: 0, y: 0, w: 200, h: 100 },
      { x: 0, y: 120, w: 200, h: 200 },
    ]);
    expect([layout.width, layout.height]).toEqual([200, 320]);
  });

  it('puts images side by side at the smallest height, and aligns unmatched sizes', () => {
    const row = stitchLayout(sizes, { direction: 'horizontal', columns: 1, gapPct: 0, match: true, align: 'center' });
    expect([row.width, row.height]).toEqual([600, 200]);
    const unmatched = stitchLayout(
      [
        { width: 100, height: 50 },
        { width: 100, height: 100 },
      ],
      { direction: 'horizontal', columns: 1, gapPct: 0, match: false, align: 'end' },
    );
    expect(unmatched.rects[0]).toEqual({ x: 0, y: 50, w: 100, h: 50 });
    const top = stitchLayout(sizes, { direction: 'vertical', columns: 1, gapPct: 0, match: false, align: 'start' });
    expect(top.rects[1]).toEqual({ x: 0, y: 200, w: 200, h: 200 });
  });

  it('lays out a grid row by row', () => {
    const four = Array.from({ length: 5 }, () => ({ width: 100, height: 100 }));
    const grid = stitchLayout(four, { direction: 'grid', columns: 2, gapPct: 10, match: true, align: 'center' });
    expect([grid.width, grid.height]).toEqual([210, 320]);
    expect(grid.rects[4]).toEqual({ x: 0, y: 220, w: 100, h: 100 });
    // More columns than images: one row.
    expect(stitchLayout(four.slice(0, 2), { direction: 'grid', columns: 9, gapPct: 0, match: true, align: 'center' }).width).toBe(200);
  });

  it('refuses empty input and empty images, and scales layouts down', () => {
    const settings = { direction: 'vertical' as const, columns: 1, gapPct: 0, match: true, align: 'center' as const };
    expect(() => stitchLayout([], settings)).toThrow(/at least one/);
    expect(() => stitchLayout([{ width: 0, height: 10 }], settings)).toThrow(/empty/);
    const half = scaleLayout({ width: 200, height: 100, rects: [{ x: 10, y: 0, w: 100, h: 100 }] }, 0.5);
    expect(half).toEqual({ width: 100, height: 50, rects: [{ x: 5, y: 0, w: 50, h: 50 }] });
  });

  it('needs two images and is a combining tool', async () => {
    await expect(stitchEngine.run([new File(['x'], 'a.png')], {}, 'png', ctx)).rejects.toThrow(/two or more/);
    expect(combinesFiles({ toolId: 'stitch-images', format: 'png', options: {} })).toBe(true);
    expect(combinesFiles({ toolId: 'gif-maker', format: 'gif', options: {} })).toBe(true);
    expect(combinesFiles({ toolId: 'split-image', format: 'zip', options: {} })).toBe(false);
  });
});

describe('Split image', () => {
  it('spreads spare pixels over the first tiles', () => {
    expect(splitLengths(10, 3)).toEqual([4, 3, 3]);
    expect(splitLengths(9, 3)).toEqual([3, 3, 3]);
  });

  it('makes tiles in reading order that cover the whole picture', () => {
    const rects = splitRects(100, 50, 2, 3);
    expect(rects).toHaveLength(6);
    expect(rects[0]).toEqual({ x: 0, y: 0, w: 34, h: 25 });
    expect(rects[5]).toEqual({ x: 67, y: 25, w: 33, h: 25 });
    expect(rects.reduce((a, r) => a + r.w * r.h, 0)).toBe(5000);
  });

  it('reads grid and carousel settings', () => {
    expect(splitGrid({ mode: 'grid', rows: 3, columns: 3 })).toEqual({ rows: 3, columns: 3 });
    expect(splitGrid({ mode: 'carousel', slides: 4 })).toEqual({ rows: 1, columns: 4 });
  });

  it('refuses bad counts', () => {
    expect(() => splitRects(100, 100, 0, 3)).toThrow(/1 or more/);
    expect(() => splitRects(100, 100, 2.5, 3)).toThrow(/whole numbers/);
    expect(() => splitRects(100, 100, 21, 1)).toThrow(/at most 20/);
    expect(() => splitRects(2, 2, 3, 1)).toThrow(/can't be cut/);
    expect(() => splitRects(100, 100, Number.NaN, 1)).toThrow();
  });
});

describe('Border & rounded corners', () => {
  it('adds a border around the picture', () => {
    const g = frameGeometry(400, 200, 'border', 10, 0);
    expect(g).toMatchObject({ width: 440, height: 240, border: 20, outerRadius: 0, crop: { x: 0, y: 0, w: 400, h: 200 } });
  });

  it('rounds corners as a share of half the short side, with the inner radius inside the border', () => {
    const g = frameGeometry(400, 200, 'rounded', 0, 50);
    expect(g.outerRadius).toBe(50);
    const bordered = frameGeometry(400, 200, 'rounded', 5, 100);
    expect(bordered.outerRadius).toBe(110);
    expect(bordered.innerRadius).toBe(100);
  });

  it('crops a circle from the centre square', () => {
    const g = frameGeometry(400, 200, 'circle', 0, 0);
    expect(g.crop).toEqual({ x: 100, y: 0, w: 200, h: 200 });
    expect(g.outerRadius).toBe(100);
  });

  it('clamps silly values and refuses empty pictures', () => {
    expect(frameGeometry(100, 100, 'border', 500, 0).border).toBe(25);
    expect(frameGeometry(100, 100, 'rounded', -3, 900).outerRadius).toBe(50);
    expect(() => frameGeometry(0, 100, 'border', 5, 0)).toThrow();
  });

  it('asks for a border width when the look is border only', async () => {
    await expect(frameEngine.run([new File(['x'], 'a.png')], { style: 'border', borderWidth: 0 }, 'png', ctx)).rejects.toThrow(/border width/);
  });
});

describe('GIF maker', () => {
  it('sizes frames from the first image, never upscaling', () => {
    expect(gifFrameSize(1200, 800, 480)).toEqual({ width: 480, height: 320 });
    expect(gifFrameSize(200, 100, 480)).toEqual({ width: 200, height: 100 });
    expect(() => gifFrameSize(0, 0, 480)).toThrow();
  });

  it('maps loop, and keeps delays playable', () => {
    expect(gifRepeat(true)).toBe(0);
    expect(gifRepeat(false)).toBe(-1);
    expect(gifDelay('500')).toBe(500);
    expect(gifDelay(1)).toBe(20);
    expect(gifDelay(999_999)).toBe(10_000);
    expect(gifDelay('fast')).toBe(500);
  });

  it('needs at least two frames and at most the limit', async () => {
    await expect(gifMakerEngine.run([new File(['x'], 'a.png')], {}, 'gif', ctx)).rejects.toThrow(/two or more/);
    const many = Array.from({ length: MAX_GIF_FRAMES + 1 }, (_, i) => new File(['x'], `${i}.png`));
    await expect(gifMakerEngine.run(many, {}, 'gif', ctx)).rejects.toMatchObject({ code: 'TOO_MANY_FILES' });
  });
});

describe('Social media image resizer', () => {
  it('has the platform sizes', () => {
    const byId = Object.fromEntries(SOCIAL_PRESETS.map((p) => [p.id, [p.width, p.height]]));
    expect(byId['instagram-post']).toEqual([1080, 1080]);
    expect(byId['instagram-story']).toEqual([1080, 1920]);
    expect(byId['youtube-thumbnail']).toEqual([1280, 720]);
    expect(byId['open-graph']).toEqual([1200, 630]);
    expect(new Set(SOCIAL_PRESETS.map((p) => p.id)).size).toBe(SOCIAL_PRESETS.length);
    const choices = getToolById('social-image-resizer')?.options.find((o) => o.id === 'preset')?.choices;
    expect(choices).toHaveLength(SOCIAL_PRESETS.length);
  });

  it('crops to fill, keeping the chosen part', () => {
    const round = (r: { x: number; y: number; w: number; h: number }) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });
    expect(round(coverRect(2000, 1000, 1080, 1080))).toEqual({ x: 500, y: 0, w: 1000, h: 1000 });
    expect(coverRect(2000, 1000, 1080, 1080, 'left').x).toBe(0);
    expect(coverRect(2000, 1000, 1080, 1080, 'right').x).toBeCloseTo(1000);
    expect(coverRect(1000, 2000, 1600, 900, 'top')).toMatchObject({ x: 0, y: 0, w: 1000 });
    expect(coverRect(1000, 2000, 1600, 900, 'top').h).toBeCloseTo(562.5);
    expect(coverRect(1000, 2000, 1600, 900, 'bottom').y).toBeCloseTo(1437.5);
  });

  it('fits the whole picture, centred', () => {
    expect(containRect(2000, 1000, 1080, 1080)).toEqual({ x: 0, y: 270, w: 1080, h: 540 });
  });

  it('refuses an unknown preset', async () => {
    await expect(socialEngine.run([new File(['x'], 'a.png')], { preset: 'myspace' }, 'jpg', ctx)).rejects.toThrow(/platform/);
  });
});

describe('Colour palette', () => {
  it('formats hex codes', () => {
    expect(toHex(255, 0, 128.4)).toBe('#ff0080');
    expect(toHex(-5, 300, 0)).toBe('#00ff00');
  });

  it('samples only opaque pixels', () => {
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 200]);
    expect(Array.from(samplePixels(data))).toEqual([0xff0000, 0x0000ff]);
    expect(samplePixels(new Uint8ClampedArray(4 * 1000).fill(255), 100).length).toBeLessThanOrEqual(100);
  });

  it('finds the main colours, most common first', () => {
    const pixels = new Uint32Array([...Array(60).fill(0xff0000), ...Array(30).fill(0x0000ff), ...Array(10).fill(0x00ff00)]);
    const colors = medianCut(pixels, 3);
    expect(colors.map((c) => c.hex)).toEqual(['#ff0000', '#0000ff', '#00ff00']);
    expect(colors[0]?.share).toBeCloseTo(0.6);
  });

  it('picks a colour that is in the picture, not a muddy average of a gradient', () => {
    // Mostly navy, a thin orange-to-navy gradient: one colour should be navy, not a navy/orange mix.
    const pixels = new Uint32Array([...Array(80).fill(0x1e3a8a), ...Array.from({ length: 20 }, (_, i) => ((0x1e + i * 10) << 16) | 0x3a00 | (0x8a - i * 5))]);
    const [main] = medianCut(pixels, 1);
    expect(main?.hex).toBe('#1e3a8a');
    expect(main?.share).toBe(1);
  });

  it('gives fewer colours when there are fewer, and none for an empty picture', () => {
    expect(medianCut(new Uint32Array(50).fill(0x123456), 6)).toHaveLength(1);
    expect(medianCut(new Uint32Array(0), 6)).toEqual([]);
    expect(medianCut(new Uint32Array([0, 0xffffff]), 99)).toHaveLength(2);
  });

  it('writes CSS variables and picks readable label colours', () => {
    const css = paletteCss([
      { r: 0, g: 0, b: 0, hex: '#000000', share: 0.5 },
      { r: 255, g: 255, b: 255, hex: '#ffffff', share: 0.5 },
    ]);
    expect(css).toBe(':root {\n  --color-1: #000000;\n  --color-2: #ffffff;\n}\n');
    expect(textColorOn({ r: 255, g: 255, b: 0 })).toBe('#000000');
    expect(textColorOn({ r: 20, g: 20, b: 80 })).toBe('#ffffff');
  });
});

describe('Image compare', () => {
  it('counts changed pixels above the threshold and paints them', () => {
    const a = solid(2, 2, [100, 100, 100, 255]);
    const b = a.slice();
    b.set([110, 100, 100, 255], 0); // Small change: under the threshold.
    b.set([255, 0, 0, 255], 4); // Big change.
    const result = diffImages(a, b, 16, [1, 2, 3]);
    expect(result.changed).toBe(1);
    expect(result.total).toBe(4);
    expect(Array.from(result.data.slice(4, 8))).toEqual([1, 2, 3, 255]);
    expect(result.data[3]).toBe(255);
    expect(diffImages(a, b, 0).changed).toBe(2);
  });

  it('counts alpha changes and refuses different sizes', () => {
    const a = solid(1, 1, [0, 0, 0, 255]);
    expect(pixelDifference(a, solid(1, 1, [0, 0, 0, 0]), 0)).toBe(255);
    expect(() => diffImages(a, solid(2, 1, [0, 0, 0, 255]))).toThrow(/same size/);
  });

  it('describes the result', () => {
    expect(describeDiff(0, 100)).toMatch(/identical/);
    expect(describeDiff(5, 1000)).toBe('5 of 1,000 pixels differ (0.50%).');
    expect(describeDiff(1, 1_000_000)).toMatch(/<0\.01%/);
    expect(describeDiff(0, 0)).toMatch(/Nothing/);
  });
});

describe('colour options', () => {
  it('reads named and custom colours, and refuses bad hex', () => {
    expect(chosenColor('white', '')).toBe('#ffffff');
    expect(chosenColor('transparent', '')).toBeNull();
    expect(chosenColor('custom', 'abc')).toBe('#aabbcc');
    expect(() => chosenColor('custom', 'red')).toThrow(/isn't a colour/);
    expect(chosenColor('nonsense', '')).toBe('#ffffff');
    expect(hexToRgb('#0a141e')).toEqual([10, 20, 30]);
  });
});

describe('Image to Base64', () => {
  it('builds safe snippets', () => {
    expect(altFromName('my-photo_2024.png')).toBe('my photo 2024');
    expect(altFromName('.png')).toBe('Image');
    expect(escapeAttribute('"><script>')).toBe('&quot;&gt;&lt;script&gt;');
    expect(imgSnippet('data:image/png;base64,AA==', 'a"b.png', { width: 2, height: 3 })).toBe(
      '<img src="data:image/png;base64,AA==" alt="a&quot;b" width="2" height="3">',
    );
    expect(cssSnippet('data:x')).toBe('background-image: url("data:x");');
  });

  it('types the data URL from the extension, not just the browser', () => {
    expect(imageMime(new File([''], 'icon.svg'))).toBe('image/svg+xml');
    expect(imageMime(new File([''], 'a.JPG'))).toBe('image/jpeg');
    expect(imageMime(new File([''], 'a.weird', { type: 'image/x-weird' }))).toBe('image/x-weird');
    expect(imageMime(new File([''], 'a.txt', { type: 'text/plain' }))).toBe('application/octet-stream');
  });

  it('outputs a data URL, an <img> tag and CSS for each image', async () => {
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'], 'dot.svg', { type: 'image/svg+xml' });
    const out = await imageToBase64.run({ text: '', files: [svg] }, {});
    const texts = out.filter((o) => o.kind === 'text').map((o) => (o.kind === 'text' ? o.text : ''));
    expect(texts[0]).toMatch(/^data:image\/svg\+xml;base64,PHN2Zy/);
    expect(texts[1]).toMatch(/^<img src="data:image\/svg\+xml;base64,[^"]+" alt="dot">$/);
    expect(texts[2]).toMatch(/^background-image: url\("data:image\/svg\+xml;base64,/);
    expect(out.some((o) => o.kind === 'image')).toBe(true);
  });
});

describe('SVG optimizer', () => {
  const icon =
    '<?xml version="1.0"?>\n<!-- Generator: Editor 1.0 -->\n<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">\n  <metadata>junk</metadata>\n  <g>\n    <rect x="10.123456" y="10.000000" width="80" height="80" fill="#ff0000"/>\n  </g>\n</svg>\n';

  it('makes SVGs smaller and keeps the drawing', () => {
    const result = optimizeSvg(icon, { precision: 3, multipass: true, removeScripts: true });
    expect(result.after).toBeLessThan(result.before);
    expect(result.data).not.toMatch(/Generator|metadata/);
    expect(result.data).toMatch(/viewBox="0 0 100 100"/);
    expect(result.data).toMatch(/fill="red"|fill="#f00"/);
  });

  it('removes scripts and event handlers by default', () => {
    const evil = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)"><rect width="1" height="1" onclick="alert(4)"/></a></svg>';
    const clean = optimizeSvg(evil, { precision: 3, multipass: true, removeScripts: true }).data;
    expect(clean).not.toMatch(/script|onload|onclick|javascript:/i);
    const kept = optimizeSvg(evil, { precision: 3, multipass: false, removeScripts: false }).data;
    expect(kept).toMatch(/onload/);
  });

  it('refuses text that is not SVG or not valid XML', () => {
    expect(() => optimizeSvg('hello', { precision: 3, multipass: true, removeScripts: true })).toThrow(/no <svg>/);
    expect(() => optimizeSvg('<svg><g></svg', { precision: 3, multipass: true, removeScripts: true })).toThrow();
  });

  it('does not blow up on entity expansion ("billion laughs")', () => {
    const laughs =
      '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;"><!ENTITY e "&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;"><!ENTITY f "&e;&e;&e;&e;&e;&e;&e;&e;&e;&e;"><!ENTITY g "&f;&f;&f;&f;&f;&f;&f;&f;&f;&f;">]><svg xmlns="http://www.w3.org/2000/svg"><text>&g;</text></svg>';
    const length = (() => {
      try {
        return optimizeSvg(laughs, { precision: 3, multipass: false, removeScripts: true }).data.length;
      } catch {
        return 0; // Refusing the file is fine too.
      }
    })();
    expect(length).toBeLessThan(1_000_000);
  });

  it('builds the SVGO config from the options and reports savings', async () => {
    expect(svgoConfig({ precision: 9, multipass: false, removeScripts: false })).toEqual({ multipass: false, floatPrecision: 6, plugins: ['preset-default'] });
    expect(svgoConfig({ precision: 2, multipass: true, removeScripts: true }).plugins).toEqual(['preset-default', 'removeScripts']);
    expect(savedPercent(200, 50)).toBe('75.0%');
    expect(savedPercent(100, 110)).toBe('−10.0%');
    expect(savedPercent(0, 0)).toBe('0%');
    const out = await svgOptimizer.run({ text: '', files: [new File(['nope'], 'bad.svg')] }, {});
    expect(out[0]).toMatchObject({ kind: 'message', tone: 'error' });
  });
});

describe('registry and search', () => {
  it('finds the new tools by what people type', () => {
    const top = (q: string) => searchTools(TOOLS, q)[0]?.id;
    expect(top('remove white background')).toBe('remove-solid-background');
    expect(top('stitch images')).toBe('stitch-images');
    expect(top('instagram grid')).toBe('split-image');
    expect(top('rounded corners')).toBe('image-border');
    expect(top('gif maker')).toBe('gif-maker');
    expect(top('compare images')).toBe('image-compare');
    expect(top('color palette')).toBe('image-palette');
    expect(top('image to base64')).toBe('image-to-base64');
    expect(top('svg optimizer')).toBe('svg-optimizer');
    expect(top('youtube thumbnail')).toBe('social-image-resizer');
  });
});

describe('review fixes', () => {
  it('only lets a chained step start from the queued file size while earlier steps keep it', () => {
    expect(keepsImageSize({ toolId: 'image-convert', format: 'png', options: { resize: 0 } })).toBe(true);
    expect(keepsImageSize({ toolId: 'image-convert', format: 'png', options: { resize: 800 } })).toBe(false);
    expect(keepsImageSize({ toolId: 'image-resize', format: 'png', options: {} })).toBe(false);
    expect(keepsImageSize({ toolId: 'image-border', format: 'png', options: {} })).toBe(false);
    expect(keepsImageSize({ toolId: 'remove-metadata', format: 'jpg', options: {} })).toBe(true);
  });

  it('takes scripts and event handlers out of the SVG preview', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><rect width="10" height="10"/></svg>';
    const preview = previewOf(svg);
    expect(preview).not.toMatch(/script|onload|alert/i);
    expect(preview).toContain('<rect');
  });
});
