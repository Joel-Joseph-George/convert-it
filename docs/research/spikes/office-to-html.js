import { renderAsync } from 'docx-preview';
import { init as pptxInit } from 'pptx-preview';
import * as XLSX from 'xlsx';

function host(width) {
  const r = document.createElement('div');
  r.style.cssText = `position:absolute;left:0;top:0;width:${width}px;background:#fff`;
  document.body.append(r);
  return r;
}

async function docxToHtml(buf) {
  const r = host(1400); const styles = document.createElement('div');
  await renderAsync(buf, r, styles, { inWrapper: false, breakPages: true, useBase64URL: true,
    ignoreLastRenderedPageBreak: false, renderHeaders: true, renderFooters: true,
    renderFootnotes: true, renderEndnotes: true, experimental: true });
  const css = [...styles.querySelectorAll('style'), ...r.querySelectorAll('style')].map(s => s.textContent).join('\n').replace(/font-family:\s*"?(Symbol|Wingdings[^;"]*)"?\s*;/gi,'font-family: inherit;').replace(/[\uf000-\uf0ff]/g,'\u2022');
  r.querySelectorAll('*').forEach(el=>{ for (const n of el.childNodes) if (n.nodeType===3 && /[\uf000-\uf0ff]/.test(n.data)) n.data=n.data.replace(/[\uf000-\uf0ff]/g,'\u2022'); });
  const first = r.querySelector('section.docx');
  const w = first?.style.width || '8.5in', h = first?.style.minHeight || first?.style.height || '11in';
  const page = `@page{size:${w} ${h};margin:0} body{margin:0} section.docx{box-shadow:none!important;margin:0!important;break-after:page;overflow:hidden;box-sizing:border-box;height:${h}!important;min-height:0!important} section.docx:last-of-type{break-after:auto}`;
  const pages = r.querySelectorAll('section.docx').length;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}\n${page}</style></head><body>${r.innerHTML}</body></html>`;
  r.remove(); return { html, pages };
}

async function pptxToHtml(buf) {
  const before = new Set(document.head.querySelectorAll('style'));
  const r = host(960);
  const p = pptxInit(r, { width: 960, height: 540, mode: 'list' });
  await p.preview(buf); await new Promise(res => setTimeout(res, 500));
  let slides = [...r.querySelectorAll("[class*='pptx-preview-slide-wrapper']")];
  slides = slides.filter(e => !slides.some(o => o !== e && o.contains(e)));
  slides.forEach(s => s.classList.add('jk-slide'));
  const css = [...document.head.querySelectorAll('style')].filter(s => !before.has(s)).map(s => s.textContent).join('\n')
    + [...r.querySelectorAll('style')].map(s => s.textContent).join('\n');
  const page = `@page{size:960px 540px;margin:0} body{margin:0} .jk-slide{margin:0!important;box-shadow:none!important;break-after:page;overflow:hidden;position:relative} .jk-slide:last-of-type{break-after:auto} [class*='pptx-preview-wrapper']{padding:0!important;margin:0!important;gap:0!important;background:none!important;height:auto!important;max-height:none!important;overflow:visible!important}`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}\n${page}</style></head><body>${r.innerHTML}</body></html>`;
  const n = slides.length; r.remove(); return { html, pages: n };
}

function xlsxToHtml(buf) {
  const wb = XLSX.read(buf, { cellStyles: true });
  const parts = wb.SheetNames.map(n => `<section class="sheet"><h2>${n}</h2>${XLSX.utils.sheet_to_html(wb.Sheets[n], { header: '', footer: '' })}</section>`);
  const css = `@page{size:A4 landscape;margin:12mm} body{font:11px system-ui,sans-serif} h2{font-size:14px;margin:0 0 6px} table{border-collapse:collapse} td{border:1px solid #bbb;padding:2px 6px} tr:first-child td{font-weight:600;background:#eef} thead{display:table-header-group} .sheet{break-after:page} .sheet:last-child{break-after:auto}`;
  return { html: `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${parts.join('')}</body></html>`, pages: wb.SheetNames.length };
}

window.convert = async (kind, url) => {
  const buf = await (await fetch(url)).arrayBuffer();
  const t0 = performance.now();
  const res = kind === 'docx' ? await docxToHtml(buf) : kind === 'pptx' ? await pptxToHtml(buf) : xlsxToHtml(buf);
  return { ...res, ms: Math.round(performance.now() - t0) };
};
