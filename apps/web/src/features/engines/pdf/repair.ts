import { PDFDocument } from 'pdf-lib';
import { EngineError } from '../types';
import { runQpdf } from '../pdfSecurity';

/**
 * Repair PDF: rebuild a damaged PDF's structure. qpdf reads the file the way a
 * careful reader does (it rebuilds a broken cross-reference table by scanning
 * the objects) and writes a clean copy. If qpdf gives up, pdf-lib, which reads
 * every object in order and ignores the table, gets a second try.
 */

export type RepairMethod = 'qpdf' | 'rebuilt';

export interface RepairResult {
  bytes: Uint8Array;
  method: RepairMethod;
  pageCount: number;
}

/** Where "%PDF-" starts; readers accept junk before it, within the first kilobyte. */
export function pdfHeaderOffset(bytes: Uint8Array): number {
  const limit = Math.min(bytes.length - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) {
      return i;
    }
  }
  return -1;
}

/** Pages in a PDF that pdf-lib can open as it is, or null if it can't (or it has none). */
async function readablePages(bytes: Uint8Array): Promise<number | null> {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true, throwOnInvalidObject: true });
    const count = doc.getPageCount();
    return count > 0 ? count : null;
  } catch {
    return null;
  }
}

async function rebuildWithPdfLib(bytes: Uint8Array, name: string): Promise<{ bytes: Uint8Array; pageCount: number }> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  } catch {
    throw new EngineError('FILE_CORRUPT', `${name} is too damaged to repair.`);
  }
  if (doc.isEncrypted) {
    throw new EngineError('INVALID_OPTIONS', `${name} is password protected. Unlock it first with Unlock PDF, then repair it.`);
  }
  let pageCount = 0;
  let out: Uint8Array | null = null;
  try {
    pageCount = doc.getPageCount();
    if (pageCount > 0) out = await doc.save();
  } catch {
    // No usable catalog or page tree.
  }
  if (!out) throw new EngineError('FILE_CORRUPT', `No pages could be recovered from ${name}.`);
  return { bytes: out, pageCount };
}

export async function repairPdf(input: Uint8Array, name = 'This PDF'): Promise<RepairResult> {
  const start = pdfHeaderOffset(input);
  if (start < 0) throw new EngineError('UNSUPPORTED_FILE_TYPE', `${name} is not a PDF (it doesn't start like one).`);
  const bytes = start > 0 ? input.slice(start) : input;

  // qpdf: exit 0 (clean) or 3 (repaired, with warnings) both give a file.
  const { code, output } = await runQpdf(bytes, []);
  if ((code === 0 || code === 3) && output) {
    const pageCount = await readablePages(output);
    if (pageCount !== null) return { bytes: output, method: 'qpdf', pageCount };
  }
  const rebuilt = await rebuildWithPdfLib(bytes, name);
  return { ...rebuilt, method: 'rebuilt' };
}
