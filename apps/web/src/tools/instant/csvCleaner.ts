import { cleanCsv, detectDelimiter, DELIMITER_NAMES, isDelimiter, parseCsv, toCsv, type Delimiter } from './csv';
import { baseName, type InstantOutput, type InstantTool } from './types';

/** Rows shown in the preview table; the download always has every row. */
export const PREVIEW_ROWS = 100;

const EXTENSION: Record<Delimiter, string> = { ',': 'csv', ';': 'csv', '\t': 'tsv', '|': 'txt' };

export const csvCleaner: InstantTool = {
  run(input, options) {
    if (!input.text.trim()) return [];
    const from: Delimiter = isDelimiter(options.inputDelimiter) ? options.inputDelimiter : detectDelimiter(input.text);
    const to: Delimiter = isDelimiter(options.outputDelimiter) ? options.outputDelimiter : from;
    const header = options.header !== false;
    const parsed = parseCsv(input.text, from);
    let report;
    try {
      report = cleanCsv(parsed, {
        trim: options.trim !== false,
        removeEmptyRows: options.removeEmptyRows !== false,
        removeEmptyColumns: options.removeEmptyColumns !== false,
        dedupe: options.dedupe === true,
        header,
        splitColumn: String(options.splitColumn ?? ''),
        splitOn: String(options.splitOn ?? ' '),
        mergeColumns: String(options.mergeColumns ?? ''),
        mergeWith: String(options.mergeWith ?? ' '),
      });
    } catch (err) {
      return [{ kind: 'message', tone: 'error', text: err instanceof Error ? err.message : String(err) }];
    }
    const { rows } = report;
    const out: InstantOutput[] = [];
    const detected = options.inputDelimiter === 'auto' || !isDelimiter(options.inputDelimiter);
    out.push({
      kind: 'message',
      tone: 'info',
      text: `${detected ? 'Detected' : 'Read as'} ${DELIMITER_NAMES[from]}-separated${to !== from ? `, saved as ${DELIMITER_NAMES[to]}-separated` : ''}.`,
    });
    const dataRows = Math.max(0, rows.length - (header ? 1 : 0));
    out.push({
      kind: 'stats',
      items: [
        { label: 'Rows', value: String(dataRows) },
        { label: 'Columns', value: String(rows[0]?.length ?? 0) },
        { label: 'Removed rows', value: String(report.removedEmptyRows + report.removedDuplicates) },
        { label: 'Removed columns', value: String(report.removedEmptyColumns) },
      ],
    });
    if (rows.length === 0) {
      out.push({ kind: 'message', tone: 'info', text: 'Nothing is left after cleaning.' });
      return out;
    }
    const width = rows[0]?.length ?? 0;
    const columns = header ? (rows[0] ?? []).map((c, i) => c || `Column ${i + 1}`) : Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
    const body = header ? rows.slice(1) : rows;
    out.push({
      kind: 'table',
      label: body.length > PREVIEW_ROWS ? `Preview (first ${PREVIEW_ROWS} of ${body.length} rows)` : 'Preview',
      columns,
      rows: body.slice(0, PREVIEW_ROWS),
    });
    const mime = to === '\t' ? 'text/tab-separated-values' : 'text/csv';
    out.push({ kind: 'text', label: 'Cleaned data', text: toCsv(rows, to), filename: `${baseName(input, 'data')}-clean.${EXTENSION[to]}`, mime });
    return out;
  },
};
