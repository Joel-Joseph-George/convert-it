import type { BrowserEngine, ConvertContext, ConvertResult } from './types';
import { EngineError } from './types';
import { createRenderHost, pagesToPdf, type LaidOutPage } from './office/pagesToPdf';
import { loadOfficeFonts } from './office/fonts';

function baseName(file: File): string {
  const dot = file.name.lastIndexOf('.');
  return dot > 0 ? file.name.slice(0, dot) : file.name;
}

function extension(file: File): string {
  return file.name.split('.').pop()?.toLowerCase() ?? '';
}

/** Lay a spreadsheet out as pages. Old .xls and OpenDocument .ods files are read by SheetJS and lose their styling. */
async function layoutSpreadsheet(data: ArrayBuffer, ext: string, host: HTMLElement): Promise<LaidOutPage[]> {
  const XLSX = await import('xlsx');
  const { default: ExcelJS } = await import('exceljs');
  const { layoutXlsx } = await import('./office/layoutXlsx');

  // SheetJS applies Excel number formats (dates, currency, percentages); ExcelJS keeps the styling.
  const sheetjs = XLSX.read(new Uint8Array(data), { cellNF: true, cellDates: false });
  const text = (sheet: string, address: string): string | undefined => {
    const cell = sheetjs.Sheets[sheet]?.[address] as { w?: string; v?: unknown } | undefined;
    if (!cell) return undefined;
    return cell.w ?? (cell.v === undefined || cell.v === null ? undefined : String(cell.v));
  };

  const workbook = new ExcelJS.Workbook();
  const xlsxBytes = ext === 'xlsx' ? data : (XLSX.write(sheetjs, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer);
  try {
    await workbook.xlsx.load(xlsxBytes);
  } catch {
    throw new EngineError('FILE_CORRUPT', 'This spreadsheet could not be read.');
  }
  return layoutXlsx(workbook, text, host);
}

async function convertOne(file: File, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  const ext = extension(file);
  const data = await file.arrayBuffer();
  await loadOfficeFonts();
  const host = createRenderHost();
  let dispose: (() => void) | undefined;
  try {
    let pages: LaidOutPage[];
    if (ext === 'docx') {
      const { layoutDocx } = await import('./office/layoutDocx');
      pages = await layoutDocx(data, host);
    } else if (ext === 'pptx') {
      const { layoutPptx } = await import('./office/layoutPptx');
      const deck = await layoutPptx(data, host);
      pages = deck.pages;
      dispose = deck.dispose;
    } else if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') {
      pages = await layoutSpreadsheet(data, ext, host);
    } else {
      throw new EngineError('UNSUPPORTED_FILE_TYPE', `.${ext} files aren't supported. Save it as .docx, .pptx or .xlsx first.`);
    }
    onProgress(0.2);
    if (pages.length === 0) throw new EngineError('CONVERSION_FAILED', `"${file.name}" has nothing to print.`);
    return await pagesToPdf(pages, (f) => onProgress(0.2 + f * 0.8), signal);
  } catch (err) {
    if (err instanceof EngineError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    if (/zip|corrupt|central directory|end of data|invalid/i.test(message)) {
      throw new EngineError('FILE_CORRUPT', `"${file.name}" could not be opened. It may be damaged or password protected.`);
    }
    throw new EngineError('CONVERSION_FAILED', `Could not convert "${file.name}": ${message}`);
  } finally {
    dispose?.();
    host.remove();
  }
}

/** Word, PowerPoint and Excel to PDF, entirely in the browser. */
export const officePdfEngine: BrowserEngine = {
  id: 'office-pdf',
  async run(files: File[], _options, _format, ctx: ConvertContext): Promise<ConvertResult[]> {
    const results: ConvertResult[] = [];
    for (const [i, file] of files.entries()) {
      if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Cancelled.');
      const bytes = await convertOne(
        file,
        (f) => ctx.onProgress(Math.round(((i + f) / files.length) * 100)),
        ctx.signal
      );
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      results.push({ filename: `${baseName(file)}.pdf`, blob, mime: 'application/pdf', sizeBytes: blob.size });
    }
    ctx.onProgress(100);
    return results;
  },
};
