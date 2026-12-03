import type ExcelJS from 'exceljs';
import type { LaidOutPage } from './pagesToPdf';

/** A4 at 96 CSS px per inch, with half-inch margins. */
const A4 = { short: 794, long: 1123 };
const MARGIN = 48;
const MIN_ZOOM = 0.45;

function argb(color: Partial<ExcelJS.Color> | undefined): string | null {
  const value = color?.argb;
  return value && value.length >= 6 ? `#${value.slice(-6)}` : null;
}

function borderCss(side: Partial<ExcelJS.Border> | undefined): string | null {
  if (!side?.style) return null;
  const width = side.style === 'thick' ? 3 : side.style === 'medium' ? 2 : 1;
  const line = side.style === 'dashed' ? 'dashed' : side.style === 'dotted' ? 'dotted' : side.style === 'double' ? 'double' : 'solid';
  return `${width}px ${line} ${argb(side.color) ?? '#000'}`;
}

function cellStyle(cell: ExcelJS.Cell): string {
  const css: string[] = [];
  const font = cell.font ?? {};
  if (font.bold) css.push('font-weight:700');
  if (font.italic) css.push('font-style:italic');
  if (font.underline) css.push('text-decoration:underline');
  if (font.strike) css.push('text-decoration:line-through');
  if (font.size) css.push(`font-size:${font.size}pt`);
  if (font.name) css.push(`font-family:"${font.name.replace(/"/g, '')}",Carlito,Calibri,Arial,sans-serif`);
  const color = argb(font.color);
  if (color) css.push(`color:${color}`);
  const fill = cell.fill;
  if (fill?.type === 'pattern' && fill.pattern !== 'none') {
    const bg = argb(fill.fgColor);
    if (bg) css.push(`background:${bg}`);
  }
  const align = cell.alignment ?? {};
  if (align.horizontal) {
    css.push(`text-align:${align.horizontal === 'centerContinuous' ? 'center' : align.horizontal === 'fill' || align.horizontal === 'distributed' ? 'justify' : align.horizontal}`);
  } else if (typeof cell.value === 'number' || cell.value instanceof Date || (cell.value && typeof cell.value === 'object' && 'result' in cell.value && typeof cell.value.result === 'number')) {
    css.push('text-align:right');
  }
  if (align.vertical) css.push(`vertical-align:${align.vertical === 'middle' ? 'middle' : align.vertical}`);
  if (align.wrapText) css.push('white-space:pre-wrap');
  if (align.indent) css.push(`padding-left:${4 + align.indent * 9}px`);
  const border = cell.border ?? {};
  for (const [side, value] of [['top', border.top], ['right', border.right], ['bottom', border.bottom], ['left', border.left]] as const) {
    const b = borderCss(value);
    if (b) css.push(`border-${side}:${b}`);
  }
  return css.join(';');
}

/** Rows to repeat at the top of every page, from the sheet's print titles ("1:2" or "$1:$1"). */
function printTitleRows(ws: ExcelJS.Worksheet): Set<number> {
  const titles = ws.pageSetup?.printTitlesRow;
  const match = titles?.replace(/\$/g, '').match(/^(\d+):(\d+)$/);
  const rows = new Set<number>();
  if (match) for (let r = Number(match[1]); r <= Number(match[2]); r++) rows.add(r);
  return rows;
}

/** Text as Excel shows it (number formats applied), keyed by "Sheet!A1". */
export type DisplayText = (sheet: string, address: string) => string | undefined;

function buildRows(ws: ExcelJS.Worksheet, text: DisplayText, colCount: number, rowCount: number): { cols: string; rows: HTMLTableRowElement[]; rowNumbers: number[] } {
  const covered = new Set<string>();
  const spans = new Map<string, { rows: number; cols: number }>();
  for (const range of (ws.model as { merges?: string[] }).merges ?? []) {
    const [a, b] = range.split(':');
    if (!a || !b) continue;
    const from = ws.getCell(a);
    const to = ws.getCell(b);
    const fromRow = Number(from.row), fromCol = Number(from.col), toRow = Number(to.row), toCol = Number(to.col);
    spans.set(from.address, { rows: toRow - fromRow + 1, cols: toCol - fromCol + 1 });
    for (let r = fromRow; r <= toRow; r++) {
      for (let c = fromCol; c <= toCol; c++) if (r !== fromRow || c !== fromCol) covered.add(`${r}:${c}`);
    }
  }

  const visibleCols: number[] = [];
  const cols: string[] = [];
  for (let c = 1; c <= colCount; c++) {
    const column = ws.getColumn(c);
    if (column.hidden) continue;
    visibleCols.push(c);
    cols.push(`<col style="width:${Math.round((column.width ?? 8.43) * 7 + 5)}px">`);
  }

  const rows: HTMLTableRowElement[] = [];
  const rowNumbers: number[] = [];
  for (let r = 1; r <= rowCount; r++) {
    const row = ws.getRow(r);
    if (row.hidden) continue;
    const tr = document.createElement('tr');
    tr.style.height = `${Math.round((row.height ?? 15) * (4 / 3))}px`;
    for (const c of visibleCols) {
      if (covered.has(`${r}:${c}`)) continue;
      const cell = row.getCell(c);
      const td = document.createElement('td');
      const span = spans.get(cell.address);
      if (span) {
        td.rowSpan = span.rows;
        td.colSpan = span.cols;
      }
      td.setAttribute('style', cellStyle(cell));
      td.textContent = text(ws.name, cell.address) ?? '';
      tr.append(td);
    }
    rows.push(tr);
    rowNumbers.push(r);
  }
  return { cols: cols.join(''), rows, rowNumbers };
}

function lastUsed(ws: ExcelJS.Worksheet): { rows: number; cols: number } {
  let rows = 0;
  let cols = 0;
  ws.eachRow({ includeEmpty: false }, (row, r) => {
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      if (cell.value !== null && cell.value !== '' || cell.fill || cell.border) {
        rows = Math.max(rows, r);
        cols = Math.max(cols, c);
      }
    });
  });
  return { rows, cols };
}

function pageShell(width: number, height: number): HTMLElement {
  const page = document.createElement('div');
  page.style.cssText = `position:relative;width:${width}px;height:${height}px;padding:${MARGIN}px;box-sizing:border-box;overflow:hidden;background:#fff;color:#000;font:11pt Carlito,Calibri,Arial,sans-serif;`;
  return page;
}

const TABLE_CSS = 'border-collapse:collapse;table-layout:fixed;';
const CELL_CSS = 'td{padding:1px 4px;overflow:hidden;white-space:nowrap;line-height:1.25;vertical-align:bottom;}';

export async function layoutXlsx(workbook: ExcelJS.Workbook, text: DisplayText, host: HTMLElement): Promise<LaidOutPage[]> {
  const style = document.createElement('style');
  style.textContent = `.xlsx-page ${CELL_CSS}`;
  host.append(style);

  const sheets = workbook.worksheets.filter((ws) => ws.state !== 'hidden' && ws.state !== 'veryHidden');
  const pages: LaidOutPage[] = [];

  for (const ws of sheets) {
    const used = lastUsed(ws);
    if (used.rows === 0) continue;
    const { cols, rows, rowNumbers } = buildRows(ws, text, used.cols, used.rows);
    const titleRows = printTitleRows(ws);

    // Measure at natural size.
    const measure = document.createElement('div');
    measure.className = 'xlsx-page';
    measure.style.cssText = 'position:absolute;left:0;top:0;';
    const table = document.createElement('table');
    table.style.cssText = TABLE_CSS;
    table.innerHTML = `<colgroup>${cols}</colgroup>`;
    const tbody = document.createElement('tbody');
    tbody.append(...rows);
    table.append(tbody);
    measure.append(table);
    host.append(measure);
    const tableWidth = table.getBoundingClientRect().width;
    const heights = rows.map((tr) => tr.getBoundingClientRect().height);

    const landscape = ws.pageSetup?.orientation === 'landscape' || (ws.pageSetup?.orientation !== 'portrait' && tableWidth > A4.short - 2 * MARGIN);
    const pageWidth = landscape ? A4.long : A4.short;
    const pageHeight = landscape ? A4.short : A4.long;
    const zoom = Math.max(MIN_ZOOM, Math.min(1, (pageWidth - 2 * MARGIN) / tableWidth));
    const titleHeight = sheets.length > 1 ? 24 : 0;
    const headerIdx = rowNumbers.map((n, i) => (titleRows.has(n) ? i : -1)).filter((i) => i >= 0);
    const headerHeight = headerIdx.reduce((sum, i) => sum + (heights[i] ?? 0), 0);
    const available = (pageHeight - 2 * MARGIN - titleHeight) / zoom - headerHeight;

    // Group body rows into pages.
    const chunks: number[][] = [];
    let current: number[] = [];
    let filled = 0;
    rows.forEach((_, i) => {
      // Print-title rows are drawn as the header on every page instead.
      if (headerIdx.includes(i)) return;
      const h = heights[i] ?? 0;
      if (current.length > 0 && filled + h > available) {
        chunks.push(current);
        current = [];
        filled = 0;
      }
      current.push(i);
      filled += h;
    });
    if (current.length) chunks.push(current);
    if (chunks.length === 0 && headerIdx.length) chunks.push([]);

    for (const [pageIndex, chunk] of chunks.entries()) {
      const page = pageShell(pageWidth, pageHeight);
      page.classList.add('xlsx-page');
      if (titleHeight) {
        const title = document.createElement('div');
        title.textContent = chunks.length > 1 && pageIndex > 0 ? `${ws.name} (continued)` : ws.name;
        title.style.cssText = `height:${titleHeight}px;font-weight:600;font-size:12pt;`;
        page.append(title);
      }
      const scaler = document.createElement('div');
      scaler.style.cssText = `transform:scale(${zoom});transform-origin:0 0;width:${tableWidth}px;`;
      const pageTable = document.createElement('table');
      pageTable.style.cssText = TABLE_CSS;
      pageTable.innerHTML = `<colgroup>${cols}</colgroup>`;
      if (headerIdx.length) {
        const thead = document.createElement('thead');
        for (const i of headerIdx) {
          const row = rows[i];
          if (row) thead.append(row.cloneNode(true));
        }
        pageTable.append(thead);
      }
      const body = document.createElement('tbody');
      for (const i of chunk) {
        const row = rows[i];
        if (row) body.append(row.cloneNode(true));
      }
      pageTable.append(body);
      scaler.append(pageTable);
      page.append(scaler);
      host.append(page);
      pages.push({ element: page });
    }
    measure.remove();
  }
  return pages;
}
