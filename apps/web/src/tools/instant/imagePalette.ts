import { context2d, decodeToCanvas, encodeCanvas, makeCanvas, resizeCanvas } from '@/features/engines/image/canvas';
import { medianCut, paletteCss, samplePixels, textColorOn, type PaletteColor } from '@/features/engines/image/palette';
import type { InstantOutput, InstantTool } from './types';

/** Colour palette from an image: the main colours as swatches, a CSS file and a PNG strip. */

/** Pictures are shrunk to this many pixels on the long side before counting colours: same colours, much faster. */
const WORKING_SIDE = 400;

async function readColors(file: File, count: number): Promise<PaletteColor[]> {
  const source = await decodeToCanvas(file);
  const k = Math.min(1, WORKING_SIDE / Math.max(source.width, source.height));
  const small = k < 1 ? resizeCanvas(source, source.width * k, source.height * k) : source;
  const { data } = context2d(small, true).getImageData(0, 0, small.width, small.height);
  return medianCut(samplePixels(data), count);
}

/** A strip of swatches, each labelled with its hex code. */
export async function paletteStrip(colors: PaletteColor[]): Promise<Blob> {
  const swatch = 160;
  const canvas = makeCanvas(swatch * colors.length, swatch);
  const c2d = context2d(canvas);
  c2d.font = '600 18px ui-monospace, Menlo, Consolas, monospace';
  c2d.textAlign = 'center';
  colors.forEach((c, i) => {
    c2d.fillStyle = c.hex;
    c2d.fillRect(i * swatch, 0, swatch, swatch);
    c2d.fillStyle = textColorOn(c);
    c2d.fillText(c.hex.toUpperCase(), i * swatch + swatch / 2, swatch - 16);
  });
  return encodeCanvas(canvas, 'png');
}

function stemOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export const imagePalette: InstantTool = {
  async run(input, options) {
    const count = Math.min(16, Math.max(2, Math.round(Number(options.count ?? 6)) || 6));
    const out: InstantOutput[] = [];
    for (const file of input.files ?? []) {
      let colors: PaletteColor[];
      try {
        colors = await readColors(file, count);
      } catch (err) {
        out.push({ kind: 'message', tone: 'error', text: err instanceof Error ? err.message : `Could not open ${file.name}.` });
        continue;
      }
      if (colors.length === 0) {
        out.push({ kind: 'message', tone: 'info', text: `${file.name} is fully transparent: there are no colours to pick.` });
        continue;
      }
      const stem = stemOf(file.name);
      out.push({
        kind: 'palette',
        label: `Colours in ${file.name}`,
        colors: colors.map((c) => ({ hex: c.hex, rgb: `rgb(${c.r}, ${c.g}, ${c.b})`, share: c.share })),
      });
      out.push({ kind: 'text', label: 'CSS variables', text: paletteCss(colors), filename: `${stem}-palette.css`, mime: 'text/css' });
      out.push({ kind: 'image', label: 'Palette strip (PNG)', blob: await paletteStrip(colors), filename: `${stem}-palette.png`, alt: `Swatches: ${colors.map((c) => c.hex).join(', ')}` });
    }
    return out;
  },
};
