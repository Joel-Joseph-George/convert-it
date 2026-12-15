import type { BrowserEngine, ConvertResult } from './types';
import { EngineError } from './types';

/**
 * Word (.docx) to plain text, clean HTML or Markdown, in the browser. A .docx
 * is a ZIP of XML: this reads the body (headings, paragraphs, bold/italic,
 * links, bulleted and numbered lists, tables) and writes it out without
 * Word's styling. Pictures and text boxes are left out.
 */

interface Run {
  text: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
  href?: string;
  br?: boolean;
}

type Block =
  | { kind: 'p'; runs: Run[] }
  | { kind: 'h'; level: number; runs: Run[] }
  | { kind: 'li'; ordered: boolean; level: number; list: string; runs: Run[] }
  | { kind: 'table'; rows: Run[][][] };

export type DocxTarget = 'txt' | 'html' | 'md';

/** Parts bigger than this (after unzipping) are refused: no real document comes close. */
const MAX_PART_BYTES = 100 * 1024 * 1024;
const PARTS = ['word/document.xml', 'word/_rels/document.xml.rels', 'word/numbering.xml', 'word/styles.xml'];

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function kids(el: Element, name?: string): Element[] {
  return Array.from(el.children).filter((c) => !name || c.localName === name);
}
function kid(el: Element | null | undefined, name: string): Element | null {
  return el ? (kids(el, name)[0] ?? null) : null;
}
function val(el: Element | null | undefined): string | null {
  return el ? el.getAttributeNS(W_NS, 'val') ?? el.getAttribute('w:val') : null;
}
/** A w:b / w:i style switch: present means on unless its value says off. */
function on(el: Element | null): boolean {
  if (!el) return false;
  const v = val(el);
  return v === null || !['0', 'false', 'off', 'none'].includes(v);
}

async function readParts(file: File): Promise<Record<string, string>> {
  const { unzipSync, strFromU8 } = await import('fflate');
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (f) => {
        if (!PARTS.includes(f.name)) return false;
        if (f.originalSize > MAX_PART_BYTES) throw new EngineError('FILE_TOO_LARGE', `"${file.name}" is too big to read.`);
        return true;
      },
    });
  } catch (err) {
    if (err instanceof EngineError) throw err;
    throw new EngineError('FILE_CORRUPT', `"${file.name}" is not a Word .docx file. Old .doc files can't be read here; save them as .docx first.`);
  }
  const out: Record<string, string> = {};
  for (const [name, data] of Object.entries(entries)) out[name] = strFromU8(data);
  if (!out['word/document.xml']) throw new EngineError('FILE_CORRUPT', `"${file.name}" has no document body.`);
  return out;
}

function parseXml(text: string | undefined): Document | null {
  if (!text) return null;
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  return doc.getElementsByTagName('parsererror').length ? null : doc;
}

/** Style id → heading level (1–6), from the style's name ("heading 2", "Title"). */
function headingStyles(styles: Document | null): Map<string, number> {
  const map = new Map<string, number>();
  if (!styles) return map;
  for (const style of Array.from(styles.getElementsByTagNameNS(W_NS, 'style'))) {
    const id = style.getAttributeNS(W_NS, 'styleId') ?? style.getAttribute('w:styleId');
    const name = (val(kid(style, 'name')) ?? '').toLowerCase();
    const m = /^heading (\d)$/.exec(name);
    if (id && m) map.set(id, Math.min(6, Number(m[1])));
    else if (id && name === 'title') map.set(id, 1);
    else if (id && name === 'subtitle') map.set(id, 2);
  }
  return map;
}

/** numId → level → ordered? */
function listKinds(numbering: Document | null): (numId: string, level: number) => boolean {
  const abstract = new Map<string, Map<number, boolean>>();
  const nums = new Map<string, string>();
  if (numbering) {
    for (const a of Array.from(numbering.getElementsByTagNameNS(W_NS, 'abstractNum'))) {
      const levels = new Map<number, boolean>();
      for (const lvl of kids(a, 'lvl')) {
        const ilvl = Number(lvl.getAttributeNS(W_NS, 'ilvl') ?? lvl.getAttribute('w:ilvl') ?? 0);
        levels.set(ilvl, val(kid(lvl, 'numFmt')) !== 'bullet');
      }
      abstract.set(a.getAttributeNS(W_NS, 'abstractNumId') ?? a.getAttribute('w:abstractNumId') ?? '', levels);
    }
    for (const n of Array.from(numbering.getElementsByTagNameNS(W_NS, 'num'))) {
      nums.set(n.getAttributeNS(W_NS, 'numId') ?? n.getAttribute('w:numId') ?? '', val(kid(n, 'abstractNumId')) ?? '');
    }
  }
  return (numId, level) => abstract.get(nums.get(numId) ?? '')?.get(level) ?? false;
}

function relTargets(rels: Document | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!rels) return map;
  for (const r of Array.from(rels.getElementsByTagName('Relationship'))) {
    const id = r.getAttribute('Id');
    const target = r.getAttribute('Target');
    if (id && target && r.getAttribute('TargetMode') === 'External') map.set(id, target);
  }
  return map;
}

/** Only links a reader can safely follow. */
function safeHref(href: string | undefined): string | undefined {
  return href && /^(https?:|mailto:)/i.test(href) ? href : undefined;
}

function readRuns(el: Element, links: Map<string, string>, href?: string): Run[] {
  const runs: Run[] = [];
  for (const c of kids(el)) {
    switch (c.localName) {
      case 'r': {
        const pr = kid(c, 'rPr');
        const style = {
          b: on(kid(pr, 'b')),
          i: on(kid(pr, 'i')),
          u: Boolean(kid(pr, 'u')) && val(kid(pr, 'u')) !== 'none',
          s: on(kid(pr, 'strike')) || on(kid(pr, 'dstrike')),
          href,
        };
        for (const part of kids(c)) {
          if (part.localName === 't') runs.push({ ...style, text: part.textContent ?? '' });
          else if (part.localName === 'tab') runs.push({ ...style, text: '\t' });
          else if (part.localName === 'br' || part.localName === 'cr') runs.push({ text: '', br: true });
          else if (part.localName === 'noBreakHyphen') runs.push({ ...style, text: '-' });
        }
        break;
      }
      case 'hyperlink': {
        const id = c.getAttributeNS(R_NS, 'id') ?? c.getAttribute('r:id');
        runs.push(...readRuns(c, links, safeHref(id ? links.get(id) : undefined) ?? href));
        break;
      }
      // Tracked insertions, smart tags, fields and content controls hold runs too.
      case 'ins':
      case 'smartTag':
      case 'fldSimple':
      case 'customXml':
        runs.push(...readRuns(c, links, href));
        break;
      case 'sdt':
        runs.push(...readRuns(kid(c, 'sdtContent') ?? c, links, href));
        break;
      default:
        break; // deletions, bookmarks, comments, proofing marks
    }
  }
  return runs;
}

export function readDocx(xml: Record<string, string>): Block[] {
  const doc = parseXml(xml['word/document.xml']);
  const body = doc ? doc.getElementsByTagNameNS(W_NS, 'body')[0] : undefined;
  if (!body) throw new EngineError('FILE_CORRUPT', 'This Word file has no readable text.');
  const headings = headingStyles(parseXml(xml['word/styles.xml']));
  const ordered = listKinds(parseXml(xml['word/numbering.xml']));
  const links = relTargets(parseXml(xml['word/_rels/document.xml.rels']));
  const blocks: Block[] = [];

  const paragraph = (p: Element): Block => {
    const pr = kid(p, 'pPr');
    const runs = readRuns(p, links);
    const styleId = val(kid(pr, 'pStyle'));
    const outline = val(kid(pr, 'outlineLvl'));
    const level = (styleId ? headings.get(styleId) : undefined) ?? (outline !== null && Number(outline) < 6 ? Number(outline) + 1 : undefined);
    if (level) return { kind: 'h', level, runs };
    const num = kid(pr, 'numPr');
    const numId = val(kid(num, 'numId'));
    if (num && numId && numId !== '0') {
      const lvl = Number(val(kid(num, 'ilvl')) ?? 0);
      return { kind: 'li', ordered: ordered(numId, lvl), level: lvl, list: numId, runs };
    }
    return { kind: 'p', runs };
  };

  const cellRuns = (tc: Element): Run[] => {
    const out: Run[] = [];
    for (const p of kids(tc, 'p')) {
      if (out.length) out.push({ text: '', br: true });
      out.push(...readRuns(p, links));
    }
    return out;
  };

  const walk = (container: Element): void => {
    for (const el of kids(container)) {
      if (el.localName === 'p') blocks.push(paragraph(el));
      else if (el.localName === 'tbl') {
        const rows = kids(el, 'tr').map((tr) => kids(tr, 'tc').map(cellRuns));
        if (rows.length) blocks.push({ kind: 'table', rows });
      } else if (el.localName === 'sdt') walk(kid(el, 'sdtContent') ?? el);
      else if (el.localName === 'ins' || el.localName === 'customXml') walk(el);
    }
  };
  walk(body);
  return blocks;
}

const plain = (runs: Run[]): string => runs.map((r) => (r.br ? '\n' : r.text)).join('');
const isEmpty = (runs: Run[]): boolean => !plain(runs).trim();

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Join neighbouring runs with the same styling (Word splits text into many runs). */
function mergeRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && !last.br && !r.br && last.b === r.b && last.i === r.i && last.u === r.u && last.s === r.s && last.href === r.href) {
      out[out.length - 1] = { ...last, text: last.text + r.text };
    } else {
      out.push(r);
    }
  }
  return out;
}

function htmlRuns(runs: Run[]): string {
  let out = '';
  for (const r of mergeRuns(runs)) {
    if (r.br) {
      out += '<br>';
      continue;
    }
    let t = escapeHtml(r.text);
    if (!t) continue;
    if (r.b) t = `<strong>${t}</strong>`;
    if (r.i) t = `<em>${t}</em>`;
    if (r.u && !r.href) t = `<u>${t}</u>`;
    if (r.s) t = `<s>${t}</s>`;
    if (r.href) t = `<a href="${escapeHtml(r.href)}">${t}</a>`;
    out += t;
  }
  return out;
}

function escapeMd(text: string): string {
  return text.replace(/([\\`*_[\]<])/g, '\\$1');
}

function mdRuns(runs: Run[]): string {
  let out = '';
  for (const r of mergeRuns(runs)) {
    if (r.br) {
      out += '  \n';
      continue;
    }
    if (!r.text) continue;
    // Keep spaces outside the markers: "**bold **" isn't bold in Markdown.
    const m = /^(\s*)(.*?)(\s*)$/s.exec(r.text);
    const [lead, core, trail] = [m?.[1] ?? '', m?.[2] ?? r.text, m?.[3] ?? ''];
    let t = escapeMd(core);
    if (t) {
      if (r.s) t = `~~${t}~~`;
      if (r.i) t = `*${t}*`;
      if (r.b) t = `**${t}**`;
      if (r.href) t = `[${t}](${r.href.replace(/[()\s]/g, encodeURIComponent)})`;
    }
    out += lead + t + trail;
  }
  return out;
}

/** Groups list items into nested lists for HTML. */
function htmlList(items: Extract<Block, { kind: 'li' }>[]): string {
  let out = '';
  const open: { tag: string; level: number }[] = [];
  for (const item of items) {
    const tag = item.ordered ? 'ol' : 'ul';
    while (open.length && (open[open.length - 1]?.level ?? 0) > item.level) out += `</li></${open.pop()?.tag}>`;
    const same = open[open.length - 1];
    if (same && same.level === item.level && same.tag !== tag) {
      // Bullets turning into numbers at the same depth: a new list.
      out += `</li></${open.pop()?.tag}>`;
    }
    const top = open[open.length - 1];
    if (!top || top.level < item.level) {
      out += `<${tag}><li>`;
      open.push({ tag, level: item.level });
    } else {
      out += '</li><li>';
    }
    out += htmlRuns(item.runs);
  }
  while (open.length) out += `</li></${open.pop()?.tag}>`;
  return out;
}

export function toHtml(blocks: Block[], title: string): string {
  const parts: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b) continue;
    if (b.kind === 'li') {
      const items: Extract<Block, { kind: 'li' }>[] = [];
      // One Word list (numbering id) at a time; the next list starts its own <ul>/<ol>.
      while (blocks[i]?.kind === 'li' && (blocks[i] as Extract<Block, { kind: 'li' }>).list === b.list) {
        items.push(blocks[i++] as Extract<Block, { kind: 'li' }>);
      }
      i--;
      parts.push(htmlList(items));
    } else if (b.kind === 'h') {
      if (!isEmpty(b.runs)) parts.push(`<h${b.level}>${htmlRuns(b.runs)}</h${b.level}>`);
    } else if (b.kind === 'p') {
      if (!isEmpty(b.runs)) parts.push(`<p>${htmlRuns(b.runs)}</p>`);
    } else {
      const rows = b.rows.map(
        (row, r) => `<tr>${row.map((cell) => (r === 0 ? `<th>${htmlRuns(cell)}</th>` : `<td>${htmlRuns(cell)}</td>`)).join('')}</tr>`,
      );
      parts.push(`<table>\n${rows.join('\n')}\n</table>`);
    }
  }
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui,sans-serif;line-height:1.6;max-width:46rem;margin:2rem auto;padding:0 1rem}table{border-collapse:collapse}th,td{border:1px solid #ccc;padding:.3rem .6rem;text-align:left;vertical-align:top}</style>
</head>
<body>
${parts.join('\n')}
</body>
</html>
`;
}

/** Number each ordered item per list and level, restarting deeper levels. */
function numberer(): (b: Extract<Block, { kind: 'li' }>) => string {
  const counts = new Map<string, number[]>();
  return (b) => {
    const levels = counts.get(b.list) ?? [];
    levels.length = b.level + 1;
    levels[b.level] = (levels[b.level] ?? 0) + 1;
    counts.set(b.list, levels);
    return b.ordered ? `${levels[b.level]}.` : '-';
  };
}

export function toMarkdown(blocks: Block[]): string {
  const out: string[] = [];
  const marker = numberer();
  let prevList = false;
  for (const b of blocks) {
    if (b.kind === 'li') {
      if (!prevList && out.length) out.push('');
      out.push(`${'   '.repeat(b.level)}${marker(b)} ${mdRuns(b.runs).trim()}`);
      prevList = true;
      continue;
    }
    if (prevList) out.push('');
    prevList = false;
    if (b.kind === 'h') {
      if (!isEmpty(b.runs)) out.push(`${'#'.repeat(b.level)} ${mdRuns(b.runs).trim()}`, '');
    } else if (b.kind === 'p') {
      if (isEmpty(b.runs)) continue;
      // A line starting like a heading, list or quote would change meaning.
      out.push(mdRuns(b.runs).trim().replace(/^(#|>|-|\+|\d+\.)/, '\\$1'), '');
    } else {
      const width = Math.max(...b.rows.map((r) => r.length));
      const cell = (runs: Run[] | undefined): string => (runs ? mdRuns(runs).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim() : '');
      const line = (row: Run[][]): string => `| ${Array.from({ length: width }, (_, i) => cell(row[i])).join(' | ')} |`;
      const [head, ...rest] = b.rows;
      out.push(line(head ?? []), `|${' --- |'.repeat(width)}`, ...rest.map(line), '');
    }
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

export function toText(blocks: Block[]): string {
  const out: string[] = [];
  const marker = numberer();
  let prevList = false;
  for (const b of blocks) {
    if (b.kind === 'li') {
      if (!prevList && out.length) out.push('');
      out.push(`${'  '.repeat(b.level)}${marker(b)} ${plain(b.runs).trim()}`);
      prevList = true;
      continue;
    }
    if (prevList) out.push('');
    prevList = false;
    if (b.kind === 'table') {
      out.push(...b.rows.map((row) => row.map((c) => plain(c).replace(/\s*\n\s*/g, ' ').trim()).join('\t')), '');
    } else if (!isEmpty(b.runs)) {
      out.push(plain(b.runs).trim(), '');
    }
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

const MIME: Record<DocxTarget, string> = {
  txt: 'text/plain;charset=utf-8',
  html: 'text/html;charset=utf-8',
  md: 'text/markdown;charset=utf-8',
};

export const docxTextEngine: BrowserEngine = {
  id: 'docx-text',
  async run(files, _options, targetFormat, ctx): Promise<ConvertResult[]> {
    const target = targetFormat as DocxTarget;
    if (!(target in MIME)) throw new EngineError('INVALID_OPTIONS', `Unsupported format: ${targetFormat}`);
    const results: ConvertResult[] = [];
    for (const [n, file] of files.entries()) {
      if (ctx.signal?.aborted) throw new EngineError('CONVERSION_CANCELLED', 'Operation was cancelled.');
      const blocks = readDocx(await readParts(file));
      const base = file.name.replace(/\.[^.]+$/, '') || file.name;
      const text = target === 'html' ? toHtml(blocks, base) : target === 'md' ? toMarkdown(blocks) : toText(blocks);
      const blob = new Blob([text], { type: MIME[target] });
      results.push({ filename: `${base}.${target}`, blob, mime: MIME[target], sizeBytes: blob.size });
      ctx.onProgress(Math.round(((n + 1) / files.length) * 100));
    }
    return results;
  },
};
