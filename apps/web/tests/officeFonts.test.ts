import { describe, expect, it } from 'vitest';
import { aliasFontFaces, METRIC_TWINS } from '@/features/engines/office/fonts';

const css = `@font-face {
  font-family: 'Carlito';
  font-style: normal;
  font-weight: 400;
  src: url(/assets/carlito-latin-400-normal.woff2) format('woff2'), url(/assets/carlito-latin-400-normal.woff) format('woff');
  unicode-range: U+0000-00FF;
}`;

describe('office fonts', () => {
  it('registers Carlito as Calibri, preferring an installed Calibri', () => {
    const out = aliasFontFaces(css, 'Carlito', 'Calibri');
    expect(out).toContain("font-family: 'Calibri'");
    expect(out).not.toContain("'Carlito'");
    expect(out).toContain("src: local('Calibri'), url(/assets/carlito-latin-400-normal.woff2)");
    // Style, weight and ranges are kept.
    expect(out).toContain('font-weight: 400');
    expect(out).toContain('unicode-range: U+0000-00FF');
  });

  it('maps the Office defaults to their metric-compatible twins', () => {
    expect(METRIC_TWINS).toEqual({ Calibri: 'Carlito', 'Calibri Light': 'Carlito', Cambria: 'Caladea' });
  });
});
