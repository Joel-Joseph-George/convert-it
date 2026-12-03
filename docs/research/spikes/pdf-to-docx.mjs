import { createRequire } from 'module'; import fs from 'fs';
const req = createRequire('/Users/joeljosephgeorge/Proj/Personal/Convert-it/apps/web/package.json');
const pdfjs = await import(req.resolve('pdfjs-dist/legacy/build/pdf.mjs'));
const D = await import(new URL('./node_modules/docx/dist/index.mjs', import.meta.url));
const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, AlignmentType } = D;

async function convert(file) {
  const t0 = Date.now();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
  const sections = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p); const vp = page.getViewport({ scale: 1 }); const H = vp.height;
    const tc = await page.getTextContent(); const styles = tc.styles;
    const items = tc.items.filter(i => i.str.trim()).map(i => { const fam = (styles[i.fontName]?.fontFamily || ''); const fn = i.fontName;
      return { s: i.str, x: i.transform[4], y: H - i.transform[5], size: Math.round(Math.hypot(i.transform[2], i.transform[3])), w: i.width, font: fn, fam }; });
    // font flags from the loaded font objects
    await page.getOperatorList();
    for (const it of items) { const f = page.commonObjs.has(it.font) ? page.commonObjs.get(it.font) : null; const n = (f?.name || '').toLowerCase(); it.bold = /bold|black|heavy/.test(n) || !!f?.bold; it.italic = /italic|oblique/.test(n) || !!f?.italic; it.fontName = (f?.name || '').replace(/^[A-Z]{6}\+/, '').split('-')[0]; }
    // lines
    items.sort((a, b) => a.y - b.y || a.x - b.x); const lines = [];
    for (const it of items) { const l = lines.at(-1); if (l && Math.abs(l.y - it.y) < it.size * 0.5) l.items.push(it); else lines.push({ y: it.y, items: [it] }); }
    for (const l of lines) { l.items.sort((a, b) => a.x - b.x); l.x = l.items[0].x; l.size = Math.max(...l.items.map(i => i.size)); l.right = Math.max(...l.items.map(i => i.x + i.w)); }
    // paragraphs: break on gap > 1.5 line, size change, or indent change
    const paras = []; let prev = null;
    for (const l of lines) { const cur = paras.at(-1);
      if (cur && prev && l.y - prev.y < prev.size * 1.6 && Math.abs(l.size - prev.size) < 1 && Math.abs(l.x - cur.x) < 20) cur.lines.push(l); else paras.push({ x: l.x, size: l.size, lines: [l] }); prev = l; }
    const body = Math.round(median(lines.map(l => l.size)));
    const children = paras.map(pa => {
      const runs = []; pa.lines.forEach((l, li) => l.items.forEach((it, k) => { const gap = k > 0 && it.x - (l.items[k - 1].x + l.items[k - 1].w) > it.size * 0.2 ? ' ' : ''; runs.push(new TextRun({ text: (li > 0 && k === 0 ? ' ' : '') + gap + it.s, bold: it.bold, italics: it.italic, size: it.size * 2, font: it.fontName || undefined })); }));
      const center = pa.lines.every(l => Math.abs((l.x + l.right) / 2 - vp.width / 2) < 15) && pa.x > 100;
      const heading = pa.size >= body + 6 ? HeadingLevel.HEADING_1 : pa.size >= body + 2 ? HeadingLevel.HEADING_2 : undefined;
      return new Paragraph({ children: runs, heading, alignment: center ? AlignmentType.CENTER : undefined, indent: { left: Math.max(0, Math.round((pa.x - 72) * 20)) } });
    });
    sections.push({ properties: { page: { size: { width: Math.round(vp.width * 20), height: Math.round(H * 20) }, margin: { top: 720, bottom: 720, left: 1440, right: 1440 } } }, children });
  }
  const buf = await Packer.toBuffer(new Document({ sections }));
  const out = file.replace(/\.pdf$/, '') + '.out.docx'; fs.writeFileSync(out, buf); console.log(file.split('/').pop(), '->', out.split('/').pop(), buf.length, 'bytes', (Date.now() - t0) + 'ms');
  return out;
}
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] || 11; };
for (const f of process.argv.slice(2)) await convert(f);
