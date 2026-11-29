import { PDFDocument, type PDFImage, type PDFPage } from 'pdf-lib';
import { EngineError } from './types';

/** Images as PDF pages, shared by the PDF Editor. */

export const A4: [number, number] = [595.28, 841.89];
const PAGE_MARGIN = 36;

/** "a4": an A4 page in the image's orientation with the image centred; "original": a page the image's size. */
export type ImageFit = 'a4' | 'original';

/**
 * Re-encode formats pdf-lib can't embed (WebP, AVIF, GIF…). Opaque images become
 * JPEG to keep the PDF small; images with transparency become PNG.
 */
async function reencode(file: File): Promise<{ bytes: ArrayBuffer; kind: 'png' | 'jpg' }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new EngineError('FILE_CORRUPT', `Could not read image ${file.name}.`);
  }
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx2d = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx2d) throw new EngineError('CONVERSION_FAILED', 'Canvas is unavailable in this browser.');
  ctx2d.drawImage(bitmap, 0, 0);
  bitmap.close();

  const pixels = ctx2d.getImageData(0, 0, canvas.width, canvas.height).data;
  let transparent = false;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] !== 255) {
      transparent = true;
      break;
    }
  }
  const kind = transparent ? 'png' : 'jpg';
  const blob = await new Promise<Blob | null>((r) =>
    canvas.toBlob(r, kind === 'png' ? 'image/png' : 'image/jpeg', 0.92)
  );
  if (!blob) throw new EngineError('CONVERSION_FAILED', `Could not convert ${file.name} for the PDF.`);
  return { bytes: await blob.arrayBuffer(), kind };
}

export async function embedImage(doc: PDFDocument, file: File): Promise<PDFImage> {
  const buffer = await file.arrayBuffer();
  const head = new Uint8Array(buffer.slice(0, 4));
  // Sniff the bytes rather than trusting the extension.
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
    return doc.embedPng(buffer);
  }
  if (head[0] === 0xff && head[1] === 0xd8) {
    return doc.embedJpg(buffer);
  }
  const { bytes, kind } = await reencode(file);
  return kind === 'png' ? doc.embedPng(bytes) : doc.embedJpg(bytes);
}

/** Add `file` as a new page of `doc`. */
export async function addImagePage(doc: PDFDocument, file: File, fit: ImageFit): Promise<PDFPage> {
  const image = await embedImage(doc, file);
  if (fit === 'original') {
    const page = doc.addPage([image.width, image.height]);
    page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    return page;
  }
  const landscape = image.width > image.height;
  const [pw, ph] = landscape ? [A4[1], A4[0]] : A4;
  const scale = Math.min((pw - PAGE_MARGIN * 2) / image.width, (ph - PAGE_MARGIN * 2) / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  const page = doc.addPage([pw, ph]);
  page.drawImage(image, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  return page;
}
