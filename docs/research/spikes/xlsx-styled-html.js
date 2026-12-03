import ExcelJS from 'exceljs';
const argb = c => c && c.argb ? '#' + c.argb.slice(-6) : null;
window.xlsxStyled = async (url) => {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await (await fetch(url)).arrayBuffer());
  const t0 = performance.now(); const out = [];
  wb.eachSheet(ws => {
    const merged = {}; const hidden = new Set();
    for (const m of ws.model.merges || []) { const [a, b] = m.split(':'); const A = ws.getCell(a), B = ws.getCell(b);
      merged[a] = { rs: B.row - A.row + 1, cs: B.col - A.col + 1 };
      for (let r = A.row; r <= B.row; r++) for (let c = A.col; c <= B.col; c++) if (r !== A.row || c !== A.col) hidden.add(r + ':' + c); }
    const cols = []; for (let c = 1; c <= ws.columnCount; c++) cols.push(`<col style="width:${((ws.getColumn(c).width || 9) * 7).toFixed(0)}px">`);
    const rows = []; let head = '';
    for (let r = 1; r <= ws.rowCount; r++) { const row = ws.getRow(r); const tds = [];
      for (let c = 1; c <= ws.columnCount; c++) { if (hidden.has(r + ':' + c)) continue; const cell = row.getCell(c);
        const st = []; const f = cell.font || {}; if (f.bold) st.push('font-weight:700'); if (f.italic) st.push('font-style:italic'); if (f.size) st.push(`font-size:${f.size}pt`); if (argb(f.color)) st.push('color:' + argb(f.color));
        const fill = cell.fill; if (fill && fill.type === 'pattern' && argb(fill.fgColor)) st.push('background:' + argb(fill.fgColor));
        const al = cell.alignment || {}; if (al.horizontal) st.push('text-align:' + al.horizontal); else if (typeof cell.value === 'number' || cell.value?.formula) st.push('text-align:right');
        if (cell.border && Object.keys(cell.border).length) st.push('border:1px solid #999');
        const m = merged[cell.address]; const span = m ? ` rowspan="${m.rs}" colspan="${m.cs}"` : '';
        const v = cell.value?.formula !== undefined ? (cell.value.result ?? '') : cell.text;
        tds.push(`<td${span} style="${st.join(';')}">${String(v).replace(/</g, '&lt;')}</td>`); }
      const tr = `<tr style="height:${(row.height || 15) * 1.33}px">${tds.join('')}</tr>`; if (r === 1) head = tr; else rows.push(tr); }
    out.push(`<section class="sheet"><h2>${ws.name}</h2><table><colgroup>${cols.join('')}</colgroup><thead>${head}</thead><tbody>${rows.join('')}</tbody></table></section>`);
  });
  const css = `@page{size:A4 landscape;margin:12mm} body{font:10pt Calibri,Carlito,system-ui,sans-serif} h2{font-size:12pt;margin:0 0 6px} table{border-collapse:collapse;table-layout:fixed} td{padding:1px 4px;overflow:hidden;white-space:nowrap} thead{display:table-header-group} .sheet{break-after:page} .sheet:last-child{break-after:auto}`;
  return { html: `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${out.join('')}</body></html>`, pages: out.length, ms: Math.round(performance.now() - t0) };
};
