import { describe, it, expect } from 'vitest';
import {
  encodeIco,
  readIcoDirectory,
  fitInSquare,
  pickedIcoSizes,
  webManifest,
  faviconSnippet,
  FAVICON_PNGS,
} from '@/features/engines/image/ico';
import { watermarkLayout, watermarkColor, TILE_ANGLE } from '@/features/engines/image/watermark';
import { outputFormatFor, parseHexColor } from '@/features/engines/image/canvas';
import {
  openStreetMapLink,
  formatCoordinates,
  formatExposure,
  formatAperture,
  formatFocalLength,
  validCoordinates,
  describeValue,
  summarize,
} from '@/tools/instant/exifViewer';
import {
  blockSize,
  clampRect,
  defaultArea,
  dragCorner,
  keyboardStep,
  minSide,
  moveRect,
  originalFormat,
  pixelRect,
  rectFromPoints,
  resizeRect,
} from '@/tools/redact/geometry';
import { INK_COLORS } from '@/features/engines/image/signature';
import { getToolById } from '@/features/registry/tools';

const fakePng = (n: number, fill: number) => new Uint8Array(n).fill(fill);

describe('ICO encoder', () => {
  it('writes the header, one directory entry per size and the PNGs in order', () => {
    const ico = encodeIco([
      { size: 32, png: fakePng(10, 0x32) },
      { size: 16, png: fakePng(7, 0x16) },
      { size: 256, png: fakePng(5, 0xff) },
    ]);
    expect(ico.length).toBe(6 + 3 * 16 + 10 + 7 + 5);
    const view = new DataView(ico.buffer);
    expect([view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true)]).toEqual([0, 1, 3]);
    // Sorted smallest first; 256 is written as 0.
    expect([ico[6], ico[7], ico[22], ico[23], ico[38], ico[39]]).toEqual([16, 16, 32, 32, 0, 0]);
    expect(view.getUint16(6 + 4, true)).toBe(1); // planes
    expect(view.getUint16(6 + 6, true)).toBe(32); // bpp
    expect(view.getUint32(6 + 8, true)).toBe(7);
    expect(view.getUint32(6 + 12, true)).toBe(54);
    expect(view.getUint32(22 + 12, true)).toBe(61);
    expect(view.getUint32(38 + 12, true)).toBe(71);
    expect(ico[54]).toBe(0x16);
    expect(ico[61]).toBe(0x32);
    expect(ico[71]).toBe(0xff);

    const dir = readIcoDirectory(ico);
    expect(dir?.map((e) => [e.width, e.height, e.bytes])).toEqual([
      [16, 16, 7],
      [32, 32, 10],
      [256, 256, 5],
    ]);
  });

  it('refuses no images and sizes over 256', () => {
    expect(() => encodeIco([])).toThrow();
    expect(() => encodeIco([{ size: 512, png: fakePng(1, 0) }])).toThrow(/256/);
    expect(readIcoDirectory(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]))).toBeNull();
  });

  it('picks the sizes from the toggles, with defaults when none are on', () => {
    expect(pickedIcoSizes({ size16: true, size64: true, size24: false })).toEqual([16, 64]);
    expect(pickedIcoSizes({})).toEqual([16, 32, 48, 256]);
  });

  it('fits the image inside the padding, centred', () => {
    expect(fitInSquare(200, 100, 100, 0)).toEqual({ x: 0, y: 25, w: 100, h: 50 });
    expect(fitInSquare(50, 50, 100, 0.1)).toEqual({ x: 10, y: 10, w: 80, h: 80 });
  });

  it('builds a manifest and snippet that point at the pack files', () => {
    const manifest = JSON.parse(webManifest('Example Website Name', '#ffffff'));
    expect(manifest.name).toBe('Example Website Name');
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(['192x192', '512x512']);
    const snippet = faviconSnippet();
    for (const href of ['/favicon.ico', '/favicon-32x32.png', '/apple-touch-icon.png', '/site.webmanifest']) {
      expect(snippet).toContain(`href="${href}"`);
    }
    expect(FAVICON_PNGS.map((p) => p.size)).toEqual([16, 32, 180, 192, 512]);
  });
});

describe('watermark layout', () => {
  it('puts single copies in the corners inside the margin, or the centre', () => {
    const at = (pos: Parameters<typeof watermarkLayout>[4]) => watermarkLayout(1000, 500, 200, 40, pos, 20).points;
    expect(at('top-left')).toEqual([{ x: 120, y: 40 }]);
    expect(at('top-right')).toEqual([{ x: 880, y: 40 }]);
    expect(at('bottom-left')).toEqual([{ x: 120, y: 460 }]);
    expect(at('bottom-right')).toEqual([{ x: 880, y: 460 }]);
    expect(at('center')).toEqual([{ x: 500, y: 250 }]);
    expect(watermarkLayout(1000, 500, 200, 40, 'center', 20).angle).toBe(0);
  });

  it('tiles diagonally across the whole image', () => {
    const { angle, points } = watermarkLayout(1000, 500, 200, 40, 'tiled', 20);
    expect(angle).toBe(TILE_ANGLE);
    expect(points.length).toBeGreaterThan(8);
    const inside = (x0: number, x1: number, y0: number, y1: number) =>
      points.some((p) => p.x >= x0 && p.x < x1 && p.y >= y0 && p.y < y1);
    expect(inside(0, 500, 0, 250)).toBe(true);
    expect(inside(500, 1000, 0, 250)).toBe(true);
    expect(inside(0, 500, 250, 500)).toBe(true);
    expect(inside(500, 1000, 250, 500)).toBe(true);
  });

  it('reads colours and refuses bad custom ones', () => {
    expect(watermarkColor('black', '')).toBe('#000000');
    expect(watermarkColor('custom', 'F80')).toBe('#ff8800');
    expect(() => watermarkColor('custom', 'orange')).toThrow(/hex/);
    expect(parseHexColor('#ABCDEF')).toBe('#abcdef');
    expect(parseHexColor('#12')).toBeNull();
  });

  it('keeps the input format for "same", JPG for the rest', () => {
    expect(outputFormatFor('a.PNG', 'same')).toBe('png');
    expect(outputFormatFor('a.webp', 'same')).toBe('webp');
    expect(outputFormatFor('a.jpeg', 'same')).toBe('jpg');
    expect(outputFormatFor('a.heic', 'same')).toBe('jpg');
    expect(outputFormatFor('a.png', 'webp')).toBe('webp');
  });
});

describe('EXIF viewer helpers', () => {
  it('builds an OpenStreetMap link from the coordinates', () => {
    expect(openStreetMapLink(52.5219, 13.4)).toBe(
      'https://www.openstreetmap.org/?mlat=52.521900&mlon=13.400000#map=16/52.521900/13.400000',
    );
    expect(openStreetMapLink(-33.8688, -151.2093)).toContain('mlat=-33.868800&mlon=-151.209300');
    expect(formatCoordinates(-33.8688, 151.2093)).toBe('33.868800° S, 151.209300° E');
    expect(validCoordinates(0, 0)).toBe(false);
    expect(validCoordinates(91, 10)).toBe(false);
    expect(validCoordinates(10, -170)).toBe(true);
  });

  it('formats exposure settings the way cameras show them', () => {
    expect(formatExposure(0.004)).toBe('1/250 s');
    expect(formatExposure(0.5)).toBe('1/2 s');
    expect(formatExposure(2)).toBe('2 s');
    expect(formatExposure(1.25)).toBe('1.3 s');
    expect(formatAperture(2.8)).toBe('f/2.8');
    expect(formatAperture(8)).toBe('f/8');
    expect(formatFocalLength(4.25, 26)).toBe('4.3 mm (26 mm in 35 mm terms)');
    expect(formatFocalLength(50, 50)).toBe('50 mm');
  });

  it('summarizes exifr output and drops a duplicated make', () => {
    const s = summarize({
      Make: 'Canon',
      Model: 'Canon EOS R5',
      LensModel: 'RF24-105mm F4 L IS USM',
      ExposureTime: 0.01,
      FNumber: 4,
      ISO: 400,
      FocalLength: 50,
      DateTimeOriginal: new Date(2024, 0, 2, 3, 4, 5),
      Orientation: 'Horizontal (normal)',
      Software: 'Firmware 1.0',
      latitude: 48.8584,
      longitude: 2.2945,
    });
    expect(s.camera).toBe('Canon EOS R5');
    expect(s.lens).toBe('RF24-105mm F4 L IS USM');
    expect([s.shutter, s.aperture, s.iso, s.focalLength]).toEqual(['1/100 s', 'f/4', 'ISO 400', '50 mm']);
    expect(s.orientation).toBe('Horizontal (normal)');
    expect(s.location).toEqual({ latitude: 48.8584, longitude: 2.2945, altitude: undefined });
    expect(summarize({ Make: 'Apple', Model: 'iPhone 15' }).camera).toBe('Apple iPhone 15');
    expect(summarize({ latitude: 0, longitude: 0 }).location).toBeUndefined();
  });

  it('describes any value on one line', () => {
    expect(describeValue(new Uint8Array(12))).toBe('(12 bytes of data)');
    expect(describeValue([1, 2, 3])).toBe('1, 2, 3');
    expect(describeValue(1 / 3)).toBe('0.333333');
    expect(describeValue({ a: 1 })).toBe('{"a":1}');
    expect(describeValue(undefined)).toBe('');
  });
});

describe('redact geometry', () => {
  const W = 1000;
  const H = 600;

  it('places new areas in the middle, shifting each next one', () => {
    const first = defaultArea(W, H, 0);
    expect(first).toEqual({ x: 350, y: 210, w: 300, h: 180 });
    const second = defaultArea(W, H, 1);
    expect(second.x).toBeGreaterThan(first.x);
    expect(second.y).toBeGreaterThan(first.y);
  });

  it('moves and resizes inside the image', () => {
    const r = { x: 900, y: 500, w: 80, h: 80 };
    expect(moveRect(r, 100, 100, W, H)).toEqual({ x: 920, y: 520, w: 80, h: 80 });
    expect(moveRect(r, -2000, 0, W, H).x).toBe(0);
    expect(resizeRect(r, 500, 500, W, H)).toEqual({ x: 900, y: 500, w: 100, h: 100 });
    expect(resizeRect(r, -500, -500, W, H)).toEqual({ x: 900, y: 500, w: minSide(W, H), h: minSide(W, H) });
    expect(keyboardStep(W, H)).toBe(10);
  });

  it('drags a corner with the opposite one fixed', () => {
    const r = { x: 100, y: 100, w: 200, h: 100 };
    expect(dragCorner('se', r, 50, 20, W, H)).toEqual({ x: 100, y: 100, w: 250, h: 120 });
    expect(dragCorner('nw', r, -50, -20, W, H)).toEqual({ x: 50, y: 80, w: 250, h: 120 });
    // Can't flip past the other corner.
    expect(dragCorner('nw', r, 500, 500, W, H)).toEqual({ x: 294, y: 194, w: 6, h: 6 });
  });

  it('turns two points into a rect clipped to the image', () => {
    expect(rectFromPoints(300, 400, 100, -50, W, H)).toEqual({ x: 100, y: 0, w: 200, h: 400 });
    expect(clampRect({ x: -10, y: 590, w: 50, h: 50 }, W, H)).toEqual({ x: 0, y: 550, w: 50, h: 50 });
    expect(pixelRect({ x: 1.5, y: 2.2, w: 3.1, h: 990 }, W, H)).toEqual({ x: 1, y: 2, w: 4, h: 598 });
  });

  it('uses blocks big enough to hide detail but never bigger than half the area', () => {
    expect(blockSize(6000, 4000, { x: 0, y: 0, w: 1000, h: 1000 })).toBe(100);
    expect(blockSize(300, 200, { x: 0, y: 0, w: 100, h: 100 })).toBe(8);
    expect(blockSize(6000, 4000, { x: 0, y: 0, w: 30, h: 30 })).toBe(15);
  });

  it('keeps the original format where it can', () => {
    expect(originalFormat('a.png')).toBe('png');
    expect(originalFormat('a.WEBP')).toBe('webp');
    expect(originalFormat('a.jpeg')).toBe('jpg');
    expect(originalFormat('a.heic')).toBe('jpg');
  });
});

describe('registry entries', () => {
  it('registers the new image tools', () => {
    expect(getToolById('exif-viewer')?.instant?.input).toBe('files');
    expect(getToolById('redact-image')?.customPage).toBe(true);
    expect(getToolById('image-watermark')?.engine.id).toBe('image-watermark');
    expect(getToolById('favicon-generator')?.alsoIn).toContain('utilities');
    expect(getToolById('image-to-ico')?.outputs[0]?.value).toBe('ico');
    expect(getToolById('signature-extractor')?.outputs[0]?.value).toBe('png');
    expect(INK_COLORS.blue).toBe('#1d4ed8');
  });
});
