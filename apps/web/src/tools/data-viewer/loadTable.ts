import * as XLSX from 'xlsx';
import { loadWorkbook } from '@/features/engines/dataEngine';
import { toTable, type Cell, type TableData } from './tableData';

export interface LoadedWorkbook {
  sheetNames: string[];
  sheet: (name: string) => TableData;
}

/** Open a CSV, TSV or Excel file with the same parser the converters use. Cells come back as shown in the sheet (formatted text). */
export async function openWorkbook(file: File): Promise<LoadedWorkbook> {
  const workbook = await loadWorkbook(file);
  const cache = new Map<string, TableData>();
  return {
    sheetNames: workbook.SheetNames,
    sheet(name) {
      let table = cache.get(name);
      if (!table) {
        const ws = workbook.Sheets[name];
        const raw: Cell[][] = ws ? XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: false, blankrows: false }) : [];
        table = toTable(raw);
        cache.set(name, table);
      }
      return table;
    },
  };
}
