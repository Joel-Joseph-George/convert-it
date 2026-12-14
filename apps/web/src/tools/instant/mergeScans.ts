import { EngineError } from '@/features/engines/types';
import { mergeScans as interleave } from '@/features/engines/pdf/scans';
import { baseName, formatBytes, type InstantOutput, type InstantTool } from './types';

/**
 * Merge front and back scans: the first file holds the fronts, the second the
 * backs (scanned from the last sheet to the first unless told otherwise).
 */
export const mergeScans: InstantTool = {
  async run(input, options) {
    const files = input.files ?? [];
    if (files.length === 0) return [];
    if (files.length === 1) {
      return [{ kind: 'message', tone: 'info', text: 'Now add the PDF with the backs of the pages.' }];
    }
    const swapped = options.frontsFile === 'second';
    const [front, back] = swapped ? [files[1], files[0]] : [files[0], files[1]];
    if (!front || !back) return [];
    try {
      const { bytes, pages, mismatch } = await interleave(await front.arrayBuffer(), await back.arrayBuffer(), {
        backsReversed: options.backsReversed !== false,
        frontName: `"${front.name}"`,
        backName: `"${back.name}"`,
      });
      const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
      const out: InstantOutput[] = [];
      out.push({
        kind: 'message',
        tone: mismatch ? 'info' : 'ok',
        text: mismatch
          ? `The files have different page counts, so the extra pages are at the end. Check the result.`
          : `Fronts from ${front.name}, backs from ${back.name}: ${pages} pages in reading order.`,
      });
      out.push({
        kind: 'file',
        label: 'Merged PDF',
        blob,
        filename: `${baseName({ text: '', fileName: front.name }, 'scans')}_merged.pdf`,
        detail: `${pages} pages · ${formatBytes(blob.size)}`,
      });
      return out;
    } catch (err) {
      return [{ kind: 'message', tone: 'error', text: err instanceof EngineError ? err.message : 'Could not merge these PDFs.' }];
    }
  },
};
