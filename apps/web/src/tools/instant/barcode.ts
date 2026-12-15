import JsBarcode from 'jsbarcode';
import { normalizeColor } from './qrCode';
import type { InstantOptions, InstantTool } from './types';

/** Barcode types offered, with what each one accepts (shown when the value doesn't fit). */
export const FORMATS: Record<string, { name: string; hint: string }> = {
  CODE128: { name: 'Code 128', hint: 'any letters, digits and symbols (ASCII)' },
  EAN13: { name: 'EAN-13', hint: '12 digits (the 13th, a check digit, is added) or 13 with a correct check digit' },
  EAN8: { name: 'EAN-8', hint: '7 digits, or 8 with a correct check digit' },
  UPC: { name: 'UPC-A', hint: '11 digits, or 12 with a correct check digit' },
  CODE39: { name: 'Code 39', hint: 'capital letters, digits, space and - . $ / + %' },
  ITF14: { name: 'ITF-14', hint: '13 digits, or 14 with a correct check digit' },
  codabar: { name: 'Codabar', hint: 'digits and - $ : / . +, optionally between A–D start and stop letters' },
};

/** Longest value we draw: a longer Code 128 is wider than any page. */
export const MAX_LENGTH = 80;

function settings(o: InstantOptions, lineColor: string, background: string): JsBarcode.Options & { format: string } {
  const format = String(o.format ?? 'CODE128');
  return {
    format: format in FORMATS ? format : 'CODE128',
    width: Math.min(6, Math.max(1, Number(o.barWidth) || 2)),
    height: Math.min(300, Math.max(20, Number(o.height) || 100)),
    displayValue: o.showText !== false,
    margin: 10,
    lineColor,
    background,
  };
}

/** Draw into `target` (an SVG or canvas element). Returns false when the value doesn't fit the format. */
function draw(target: SVGSVGElement | HTMLCanvasElement, value: string, opts: JsBarcode.Options): boolean {
  let ok = true;
  try {
    JsBarcode(target, value, { ...opts, valid: (v) => (ok = v) });
  } catch {
    return false;
  }
  return ok;
}

export const barcode: InstantTool = {
  async run(input, options) {
    const value = input.text.trim();
    if (!value) return [];
    const spec = FORMATS[String(options.format ?? 'CODE128')] ?? FORMATS.CODE128;
    if (value.length > MAX_LENGTH) return [{ kind: 'message', tone: 'error', text: `Keep it to ${MAX_LENGTH} characters or fewer.` }];
    const line = normalizeColor(options.foreground);
    const bg = normalizeColor(options.background);
    if (!line || !bg) return [{ kind: 'message', tone: 'error', text: 'Colours must be hex values like #000000 or #fff.' }];
    const opts = settings(options, line, bg);

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const canvas = document.createElement('canvas');
    if (!draw(svg, value, opts) || !draw(canvas, value, opts)) {
      return [{ kind: 'message', tone: 'error', text: `This value can't be a ${spec?.name ?? 'barcode'}. It takes ${spec?.hint ?? 'other characters'}.` }];
    }
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const svgText = new XMLSerializer().serializeToString(svg);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png) return [{ kind: 'message', tone: 'error', text: 'This browser could not draw the barcode.' }];
    const file = value.replace(/[^A-Za-z0-9-]+/g, '-').slice(0, 40).replace(/^-|-$/g, '') || 'barcode';
    return [
      { kind: 'image', label: 'Barcode', blob: png, filename: `barcode-${file}.png`, alt: `${spec?.name ?? 'Barcode'} for ${value}` },
      { kind: 'file', label: 'SVG, scales to any size', blob: new Blob([svgText], { type: 'image/svg+xml' }), filename: `barcode-${file}.svg` },
    ];
  },
};
