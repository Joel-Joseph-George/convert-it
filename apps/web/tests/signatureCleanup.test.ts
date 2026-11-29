import { describe, it, expect } from 'vitest';
import { cleanupSignature, type Rgba } from '@/tools/pdf-pages/signatureCleanup';

/** A 300×200 photo of paper: light on the left, in shadow on the right. */
function paperPhoto(): Rgba {
  const width = 300;
  const height = 200;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = Math.round(235 - (x / width) * 110); // 235 → 125: a strong shadow
      const i = (y * width + x) * 4;
      data[i] = v;
      data[i + 1] = v - 4; // slightly warm paper
      data[i + 2] = v - 10;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

/** Paint a dark-blue pen stroke (rectangle) at 30% of the local paper brightness. */
function stroke(img: Rgba, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      img.data[i] = Math.round((img.data[i] ?? 0) * 0.15);
      img.data[i + 1] = Math.round((img.data[i + 1] ?? 0) * 0.2);
      img.data[i + 2] = Math.round((img.data[i + 2] ?? 0) * 0.45);
    }
  }
}

function must<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('expected a result');
  return value;
}

const alphaAt = (img: Rgba, x: number, y: number): number => img.data[(y * img.width + x) * 4 + 3] ?? -1;

describe('signature cleanup', () => {
  it('removes paper even where it is in shadow, keeps the ink, and crops', () => {
    const photo = paperPhoto();
    stroke(photo, 20, 90, 280, 96); // a long line through light and shadow
    stroke(photo, 40, 60, 46, 130);
    const result = cleanupSignature(photo, { cleanup: 50, ink: null });
    expect(result?.keptTransparency).toBe(false);
    const img = must(result).image;
    // Cropped to the strokes plus 8px padding.
    expect(img.width).toBe(260 + 16);
    expect(img.height).toBe(70 + 16);
    // Ink is opaque on both the light and the shadowed side; paper is clear.
    expect(alphaAt(img, 8 + 10, 8 + 32)).toBe(255);
    expect(alphaAt(img, 8 + 250, 8 + 32)).toBe(255);
    expect(alphaAt(img, 8 + 250, 8 + 5)).toBe(0);
    expect(alphaAt(img, 8 + 100, 8 + 60)).toBe(0);
    // Original ink colour is kept (blue-ish, not recoloured).
    const i = ((8 + 32) * img.width + 8 + 10) * 4;
    expect(img.data[i + 2]).toBeGreaterThan(img.data[i] ?? 0);
  });

  it('drops dust specks but keeps the signature', () => {
    const photo = paperPhoto();
    stroke(photo, 50, 100, 250, 104);
    stroke(photo, 10, 10, 12, 12); // 2×2 speck far away
    const img = must(cleanupSignature(photo, { cleanup: 50, ink: null })).image;
    expect(img.width).toBe(200 + 16); // the speck did not stretch the crop
  });

  it('recolours the ink when asked', () => {
    const photo = paperPhoto();
    stroke(photo, 50, 100, 250, 104);
    const img = must(cleanupSignature(photo, { cleanup: 50, ink: '#1d4ed8' })).image;
    const i = ((8 + 2) * img.width + 8 + 100) * 4;
    expect([img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]).toEqual([0x1d, 0x4e, 0xd8, 255]);
  });

  it('keeps an existing transparent PNG as it is, only cropped', () => {
    const width = 100;
    const height = 50;
    const data = new Uint8ClampedArray(width * height * 4); // fully transparent
    for (let y = 20; y < 30; y++) {
      for (let x = 10; x < 90; x++) {
        const i = (y * width + x) * 4;
        data.set([200, 30, 30, 180], i); // light red, semi-transparent ink
      }
    }
    const result = cleanupSignature({ data, width, height }, { cleanup: 90, ink: null });
    expect(result?.keptTransparency).toBe(true);
    const img = must(result).image;
    expect([img.width, img.height]).toEqual([80 + 16, 10 + 16]);
    const i = (8 * img.width + 8) * 4;
    expect(Array.from(img.data.subarray(i, i + 4))).toEqual([200, 30, 30, 180]);
  });

  it('returns null for a blank page', () => {
    expect(cleanupSignature(paperPhoto(), { cleanup: 50, ink: null })).toBeNull();
  });

  it('a higher cleanup setting removes faint marks a lower one keeps', () => {
    const photo = paperPhoto();
    stroke(photo, 50, 100, 250, 104);
    // A faint pencil smudge: 25% darker than the paper.
    for (let y = 40; y < 60; y++) {
      for (let x = 60; x < 120; x++) {
        const i = (y * photo.width + x) * 4;
        for (let c = 0; c < 3; c++) photo.data[i + c] = Math.round((photo.data[i + c] ?? 0) * 0.75);
      }
    }
    const gentle = must(cleanupSignature(photo, { cleanup: 10, ink: null })).image;
    const strong = must(cleanupSignature(photo, { cleanup: 90, ink: null })).image;
    expect(gentle.height).toBeGreaterThan(strong.height);
    expect(strong.height).toBe(4 + 16);
  });
});
