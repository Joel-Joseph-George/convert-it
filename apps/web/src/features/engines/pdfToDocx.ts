import type * as PdfJs from 'pdfjs-dist';
import type { BrowserEngine, ConvertContext, ConvertResult } from './types';
import { EngineError } from './types';

/**
 * PDF to editable Word, in the browser: text, paragraphs, headings, bold and
 * italic. Images, colours and exact positions are not kept, so the tool is
 * labelled "basic layout".
 */

interface Item {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
  font: string;
  bold: boolean;
  italic: boolean;
}
interface Line { y: number; x: number; right: number; size: number; items: Item[] }
interface Para { x: number; size: number; lines: Line[] }

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 11;
};

/** Group text items into lines (same baseline), then lines into paragraphs. */
export function groupParagraphs(items: Item[]): Para[] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: Line[] = [];
  for (const item of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - item.y) < item.size * 0.5) last.items.push(item);
    else lines.push({ y: item.y, x: 0, right: 0, size: 0, items: [item] });
  }
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    line.x = line.items[0]?.x ?? 0;
    line.size = Math.max(...line.items.map((i) => i.size));
    line.right = Math.max(...line.items.map((i) => i.x + i.width));
  }
  // A new paragraph starts at a gap of more than about one blank line, a change of size or indent.
  const paras: Para[] = [];
  let previous: Line | undefined;
  for (const line of lines) {
    const current = paras[paras.length - 1];
    if (
      current && previous &&
      line.y - previous.y < previous.size * 1.6 &&
      Math.abs(line.size - previous.size) < 1 &&
      Math.abs(line.x - current.x) < 20
    ) {
      current.lines.push(line);
    } else {
      paras.push({ x: line.x, size: line.size, lines: [line] });
    }
    previous = line;
  }
  return paras;
}

async function pageItems(page: PdfJs.PDFPageProxy, height: number): Promise<Item[]> {
  const content = await page.getTextContent();
  // Fonts are loaded while the operator list is built; their names tell bold and italic apart.
  await page.getOperatorList();
  const items: Item[] = [];
  for (const raw of content.items) {
    if (!('str' in raw) || !raw.str.trim()) continue;
    let name = '';
    let bold = false;
    let italic = false;
    try {
      const font = page.commonObjs.has(raw.fontName) ? (page.commonObjs.get(raw.fontName) as { name?: string; bold?: boolean; italic?: boolean } | null) : null;
      name = (font?.name ?? '').replace(/^[A-Z]{6}\+/, '');
      bold = /bold|black|heavy|semibold/i.test(name) || Boolean(font?.bold);
      italic = /italic|oblique/i.test(name) || Boolean(font?.italic);
    } catch {
      // Font details are a nicety; plain text is still right without them.
    }
    items.push({
      text: raw.str,
      x: raw.transform[4] as number,
      y: height - (raw.transform[5] as number),
      width: raw.width,
      size: Math.round(Math.hypot(raw.transform[2] as number, raw.transform[3] as number)) || 11,
      font: name.split(/[-,]/)[0] ?? '',
      bold,
      italic,
    });
  }
  return items;
}

async function convert(file: File, ctx: ConvertContext, index: number, total: number): Promise<Blob> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = `${__VENDOR__.pdfjs}/pdf.worker.min.mjs`;
  const D = await import('docx');
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    let pdf: PdfJs.PDFDocumentProxy;
    try {
      pdf = await task.promise;
    } catch (err) {
      if ((err as Error).name === 'PasswordException') throw new EngineError('INVALID_OPTIONS', 'This PDF is password protected. Unlock it first.');
      throw new EngineError('FILE_CORRUPT', `"${file.name}" could not be read as a PDF.`);
    }

    const sections: import('docx').ISectionOptions[] = [];
    let textFound = false;
    for (let p = 1; p <= pdf.numPages; p++) {
      if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
      const page = await pdf.getPage(p);
      const { width, height } = page.getViewport({ scale: 1 });
      const items = await pageItems(page, height);
      if (items.length) textFound = true;
      const paras = groupParagraphs(items);
      const body = median(paras.flatMap((pa) => pa.lines.map((l) => l.size)));

      const children = paras.map((para) => {
        const runs: import('docx').TextRun[] = [];
        para.lines.forEach((line, li) => {
          line.items.forEach((item, k) => {
            const prev = line.items[k - 1];
            const gap = prev && item.x - (prev.x + prev.width) > item.size * 0.2 && !/\s$/.test(prev.text) ? ' ' : '';
            const lineJoin = li > 0 && k === 0 ? ' ' : '';
            runs.push(new D.TextRun({
              text: lineJoin + gap + item.text,
              bold: item.bold,
              italics: item.italic,
              size: item.size * 2,
              font: item.font || undefined,
            }));
          });
        });
        const centered = para.x > 100 && para.lines.every((l) => Math.abs((l.x + l.right) / 2 - width / 2) < 15);
        const heading = para.size >= body + 6 ? D.HeadingLevel.HEADING_1 : para.size >= body + 2 ? D.HeadingLevel.HEADING_2 : undefined;
        return new D.Paragraph({
          children: runs,
          heading,
          alignment: centered ? D.AlignmentType.CENTER : undefined,
          indent: centered ? undefined : { left: Math.max(0, Math.round((para.x - 72) * 20)) },
        });
      });

      sections.push({
        properties: {
          page: {
            size: { width: Math.round(width * 20), height: Math.round(height * 20) },
            margin: { top: 720, bottom: 720, left: 1440, right: 1440 },
          },
        },
        children: children.length ? children : [new D.Paragraph('')],
      });
      page.cleanup();
      ctx.onProgress(Math.round(((index + p / pdf.numPages) / total) * 95));
    }

    if (!textFound) {
      throw new EngineError('CONVERSION_FAILED', `No text found in "${file.name}". If it is a scan, run OCR PDF on it first.`);
    }
    return await D.Packer.toBlob(new D.Document({ sections }));
  } finally {
    await task.destroy();
  }
}

export const pdfDocxEngine: BrowserEngine = {
  id: 'pdf-docx',
  async run(files, _options, _format, ctx): Promise<ConvertResult[]> {
    const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      const out = await convert(file, ctx, i, files.length);
      const blob = new Blob([out], { type: mime });
      const base = file.name.replace(/\.pdf$/i, '') || 'document';
      results.push({ filename: `${base}.docx`, blob, mime, sizeBytes: blob.size });
    }
    ctx.onProgress(100);
    return results;
  },
};
