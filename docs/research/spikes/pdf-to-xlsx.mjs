import { createRequire } from 'module';
const req = createRequire('/Users/joeljosephgeorge/Proj/Personal/Convert-it/apps/web/package.json');
const pdfjs = await import(req.resolve('pdfjs-dist/legacy/build/pdf.mjs'));
const XLSX = req('xlsx');
import fs from 'fs';
const { OPS } = pdfjs;
const cluster = (vals, tol) => { const s = [...vals].sort((a, b) => a - b), out = []; for (const v of s) { if (out.length && v - out[out.length - 1].at(-1) <= tol) out[out.length - 1].push(v); else out.push([v]); } return out.map(g => g.reduce((a, b) => a + b) / g.length); };

async function pageTables(page) {
  const vp = page.getViewport({ scale: 1 }); const H = vp.height;
  const tc = await page.getTextContent();
  const words = tc.items.filter(i => i.str.trim()).map(i => ({ s: i.str, x: i.transform[4], y: H - i.transform[5], w: i.width, h: i.height || Math.abs(i.transform[3]) }));
  const ol = await page.getOperatorList(); const H_ = [], V_ = [];
  let ctm = [1,0,0,1,0,0]; const stack = [];
  const mul = (m, n) => [m[0]*n[0]+m[2]*n[1], m[1]*n[0]+m[3]*n[1], m[0]*n[2]+m[2]*n[3], m[1]*n[2]+m[3]*n[3], m[0]*n[4]+m[2]*n[5]+m[4], m[1]*n[4]+m[3]*n[5]+m[5]];
  const tp = (x, y) => [ctm[0]*x+ctm[2]*y+ctm[4], H - (ctm[1]*x+ctm[3]*y+ctm[5])];
  const seg = (a, b) => { const dx = Math.abs(a[0]-b[0]), dy = Math.abs(a[1]-b[1]);
    if (dy < 1.5 && dx > 4) H_.push({ y: (a[1]+b[1])/2, x0: Math.min(a[0],b[0]), x1: Math.max(a[0],b[0]) });
    else if (dx < 1.5 && dy > 4) V_.push({ x: (a[0]+b[0])/2, y0: Math.min(a[1],b[1]), y1: Math.max(a[1],b[1]) }); };
  for (let k = 0; k < ol.fnArray.length; k++) { const fn = ol.fnArray[k], a = ol.argsArray[k];
    if (fn === OPS.save) stack.push(ctm); else if (fn === OPS.restore) ctm = stack.pop() || ctm; else if (fn === OPS.transform) ctm = mul(ctm, a);
    else if (fn === OPS.constructPath) { const d = a[1]?.[0]; if (!d) continue; let i = 0, cur = null, start = null; const pts = [];
      while (i < d.length) { const op = d[i++];
        if (op === 0) { cur = start = tp(d[i], d[i+1]); i += 2; }
        else if (op === 1) { const n = tp(d[i], d[i+1]); i += 2; if (cur) seg(cur, n); cur = n; }
        else if (op === 2) { i += 6; cur = tp(d[i-2], d[i-1]); } else if (op === 3) { i += 4; cur = tp(d[i-2], d[i-1]); }
        else if (op === 4) { if (cur && start) seg(cur, start); cur = start; } else break; } } }
  // thin filled rects (borders drawn as fills) become lines
  const thinH = H_.filter(e => true), thinV = V_;
  // keep only horizontals that intersect at least 2 verticals and vice versa
  const Hk = H_.filter(h => V_.filter(v => v.x >= h.x0-2 && v.x <= h.x1+2 && h.y >= v.y0-2 && h.y <= v.y1+2).length >= 2);
  const Vk = V_.filter(v => H_.filter(h => v.x >= h.x0-2 && v.x <= h.x1+2 && h.y >= v.y0-2 && h.y <= v.y1+2).length >= 2);
  H_.length = 0; H_.push(...Hk); V_.length = 0; V_.push(...Vk);
  // connected components of intersecting lines = tables; drop page-sized frames
  const Hf = H_.filter(h => h.x1 - h.x0 < vp.width * 0.85), Vf = V_.filter(v => v.y1 - v.y0 < H * 0.85);
  const L = [...Hf.map(h => ({ t: 'h', ...h })), ...Vf.map(v => ({ t: 'v', ...v }))]; const par = L.map((_, i) => i);
  const find = i => par[i] === i ? i : (par[i] = find(par[i]));
  const hit = (h, v) => v.x >= h.x0-2 && v.x <= h.x1+2 && h.y >= v.y0-2 && h.y <= v.y1+2;
  for (let i = 0; i < L.length; i++) for (let j = 0; j < L.length; j++) if (L[i].t === 'h' && L[j].t === 'v' && hit(L[i], L[j])) par[find(i)] = find(j);
  const comps = {}; L.forEach((l, i) => (comps[find(i)] ||= []).push(l));
  const tables = [];
  for (const c of Object.values(comps)) { const hs = c.filter(l => l.t === 'h'), vs = c.filter(l => l.t === 'v'); if (hs.length < 2 || vs.length < 2) continue;
    const ys = cluster(hs.map(e => e.y), 2.5), xs = cluster(vs.map(e => e.x), 2.5);
    if ((xs.at(-1) - xs[0]) > vp.width * 0.9 && (ys.at(-1) - ys[0]) > H * 0.9) continue; // page frame
    // drop outer frame lines that only form the page/section border
    const rows = []; for (let r = 0; r < ys.length - 1; r++) rows.push(Array(xs.length - 1).fill(''));
    for (const t of words) { const cx = t.x + t.w / 2, cy = t.y - t.h / 2; const r = ys.findIndex((y, i) => i < ys.length - 1 && cy >= y && cy < ys[i + 1]); const cc = xs.findIndex((x, i) => i < xs.length - 1 && cx >= x && cx < xs[i + 1]); if (r >= 0 && cc >= 0) { rows[r][cc] = (rows[r][cc] ? rows[r][cc] + ' ' : '') + t.s; t.used = 1; } }
    const keepCols = rows[0].map((_, ci) => rows.some(r => r[ci])); tables.push(rows.filter(r => r.some(Boolean)).map(r => r.filter((_, ci) => keepCols[ci]))); }
  if (tables.length) return { mode: 'lattice', rows: tables.flatMap((t, i) => i ? [[], ...t] : t), placed: words.filter(w => w.used).length, words: words.length, tables: tables.length };
  // stream fallback: rows by y, columns by x-start clusters
  const lines = cluster(words.map(w => Math.round(w.y)), 3); const colX = cluster(words.map(w => w.x), 12);
  const rows = lines.map(y => { const row = colX.map(() => ''); for (const w of words.filter(w => Math.abs(w.y - y) <= 3)) { let c = 0; for (let i = 0; i < colX.length; i++) if (w.x >= colX[i] - 12) c = i; row[c] = (row[c] ? row[c] + ' ' : '') + w.s; } return row; });
  return { mode: 'stream', rows, placed: words.length, words: words.length };
}

for (const f of process.argv.slice(2)) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(f)), verbosity: 0 }).promise;
  const wb = XLSX.utils.book_new(); const t0 = Date.now(); let all = [];
  for (let p = 1; p <= doc.numPages; p++) { const t = await pageTables(await doc.getPage(p)); all.push(`p${p}:${t.mode} ${t.rows.length}x${t.rows[0]?.length ?? 0} placed ${t.placed}/${t.words}`); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(t.rows.map(r => r.map(v => (/^-?\d+(\.\d+)?$/.test(v) ? +v : v)))), 'Page ' + p);
    if (p <= 2) console.log(f.split('/').pop(), 'p' + p, JSON.stringify(t.rows.slice(0, 5))); }
  XLSX.writeFile(wb, f.replace(/\.pdf$/, '') + '.out.xlsx'); console.log('  ', all.join(' | '), (Date.now() - t0) + 'ms');
}
