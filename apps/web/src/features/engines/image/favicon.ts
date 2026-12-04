import { EngineError, type BrowserEngine, type ConvertResult } from '../types';
import {
  baseNameOf,
  checkCancelled,
  context2d,
  decodeToCanvas,
  encodeCanvas,
  makeCanvas,
  parseHexColor,
  resizeCanvas,
} from './canvas';
import {
  encodeIco,
  FAVICON_ICO_SIZES,
  FAVICON_PNGS,
  faviconSnippet,
  fitInSquare,
  pickedIcoSizes,
  webManifest,
} from './ico';

/** Favicon pack (ZIP) and Image to ICO. */

const BACKGROUNDS: Record<string, string | null> = {
  transparent: null,
  white: '#ffffff',
  black: '#000000',
};

function backgroundOf(options: Record<string, string | number | boolean>): string | null {
  const choice = String(options.background ?? 'transparent');
  if (choice === 'custom') {
    const raw = String(options.customBackground ?? '');
    const hex = parseHexColor(raw);
    if (!hex) throw new EngineError('INVALID_OPTIONS', `"${raw}" isn't a colour. Use a hex code such as #0f172a.`);
    return hex;
  }
  return BACKGROUNDS[choice] ?? null;
}

/** The picture centred on a square, with padding and an optional background. */
function squareMaster(source: HTMLCanvasElement, padding: number, background: string | null): HTMLCanvasElement {
  const side = Math.min(2048, Math.max(512, source.width, source.height));
  const master = makeCanvas(side, side);
  const ctx = context2d(master);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, side, side);
  }
  const box = fitInSquare(source.width, source.height, side, padding);
  const w = Math.max(1, Math.round(box.w));
  const h = Math.max(1, Math.round(box.h));
  ctx.drawImage(resizeCanvas(source, w, h), Math.round(box.x), Math.round(box.y));
  return master;
}

async function pngAt(master: HTMLCanvasElement, size: number, background?: string): Promise<Uint8Array> {
  let canvas = resizeCanvas(master, size, size);
  if (background) {
    const filled = makeCanvas(size, size);
    const ctx = context2d(filled);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(canvas, 0, 0);
    canvas = filled;
  }
  return new Uint8Array(await (await encodeCanvas(canvas, 'png')).arrayBuffer());
}

async function prepare(file: File, options: Record<string, string | number | boolean>) {
  const background = backgroundOf(options);
  const padding = Math.min(40, Math.max(0, Number(options.padding ?? 0))) / 100;
  const source = await decodeToCanvas(file);
  return { background, master: squareMaster(source, padding, background) };
}

export const faviconEngine: BrowserEngine = {
  id: 'image-favicon',
  async run(files, options, _format, ctx) {
    const { createZipArchive } = await import('../zipUtil');
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx);
      const { background, master } = await prepare(file, options);
      const entries: { name: string; data: Uint8Array | string }[] = [];
      const ico = await Promise.all(FAVICON_ICO_SIZES.map(async (size) => ({ size, png: await pngAt(master, size) })));
      entries.push({ name: 'favicon.ico', data: encodeIco(ico) });
      for (const { name, size } of FAVICON_PNGS) {
        checkCancelled(ctx);
        // iOS shows a transparent home-screen icon on black, so it gets white instead.
        const fill = name === 'apple-touch-icon.png' && !background ? '#ffffff' : undefined;
        entries.push({ name, data: await pngAt(master, size, fill) });
      }
      entries.push({ name: 'site.webmanifest', data: webManifest(String(options.appName ?? ''), background ?? '#ffffff') });
      entries.push({ name: 'favicon-snippet.html', data: faviconSnippet() });
      const blob = await createZipArchive(entries);
      results.push({
        filename: `${baseNameOf(file.name)}_favicons.zip`,
        blob,
        mime: 'application/zip',
        sizeBytes: blob.size,
      });
      ctx.onProgress(Math.round(((i + 1) / files.length) * 100));
    }
    return results;
  },
};

export const icoEngine: BrowserEngine = {
  id: 'image-ico',
  async run(files, options, _format, ctx) {
    const sizes = pickedIcoSizes(options);
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      checkCancelled(ctx);
      const { master } = await prepare(file, options);
      const images = await Promise.all(sizes.map(async (size) => ({ size, png: await pngAt(master, size) })));
      const bytes = encodeIco(images);
      const blob = new Blob([bytes.slice().buffer], { type: 'image/x-icon' });
      results.push({
        filename: `${baseNameOf(file.name)}.ico`,
        blob,
        mime: blob.type,
        sizeBytes: blob.size,
      });
      ctx.onProgress(Math.round(((i + 1) / files.length) * 100));
    }
    return results;
  },
};
