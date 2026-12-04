import { strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import TurndownService from 'turndown';
import { EngineError } from '../types';
import { decodeDataUrl } from '../logoImage';

/**
 * EPUB in the browser: an EPUB is a ZIP of XHTML chapters listed, in reading
 * order, by a package file (OPF). Reading joins the chapters into one HTML
 * body; writing builds a minimal EPUB 3 from Markdown.
 */

export interface EpubImage {
  bytes: Uint8Array;
  mime: string;
}

export interface EpubBook {
  title: string;
  author: string;
  language: string;
  /** Chapters in reading order. Images point at `images/<name>`; links between chapters at `#c<n>…`. */
  chapters: { id: string; html: string }[];
  /** Pictures used by the chapters, keyed by the `images/<name>` path they are referenced by. */
  images: Map<string, EpubImage>;
}

const DC = 'http://purl.org/dc/elements/1.1/';
const XHTML = 'http://www.w3.org/1999/xhtml';

/** Font obfuscation, which every reader undoes on its own; anything else in encryption.xml is DRM. */
const FONT_OBFUSCATION = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']);

const IMAGE_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
};

function bad(message: string): EngineError {
  return new EngineError('CONVERSION_FAILED', message);
}

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) throw bad("This EPUB's package file is damaged.");
  return doc;
}

/** Chapters are XHTML, but real books often aren't well-formed: fall back to the forgiving HTML parser. */
function parseChapter(text: string): Document {
  const xml = new DOMParser().parseFromString(text, 'application/xhtml+xml');
  if (xml.getElementsByTagName('parsererror').length === 0 && xml.getElementsByTagName('body')[0]) return xml;
  return new DOMParser().parseFromString(text, 'text/html');
}

/** Resolve `href` against the folder of `from`, as zip paths ("OEBPS/Text/ch1.xhtml"). Drops the #fragment. */
export function resolvePath(from: string, href: string): string {
  const clean = href.split('#')[0] ?? '';
  let path: string;
  try {
    path = decodeURIComponent(clean);
  } catch {
    path = clean;
  }
  if (path.startsWith('/')) return path.slice(1);
  const parts = from.split('/').slice(0, -1);
  for (const part of path.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

function fragmentOf(href: string): string {
  const i = href.indexOf('#');
  return i < 0 ? '' : href.slice(i + 1);
}

const hasScheme = (href: string): boolean => /^[a-z][a-z0-9+.-]*:/i.test(href);

function text(el: Element | undefined | null): string {
  return el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/** Read an EPUB file into its chapters, pictures and title. */
export function readEpub(bytes: Uint8Array): EpubBook {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw bad("This file isn't an EPUB (it couldn't be opened as one).");
  }
  const read = (path: string): string | null => {
    const data = files[path];
    return data ? new TextDecoder().decode(data) : null;
  };

  const encryption = read('META-INF/encryption.xml');
  if (encryption) {
    const methods = [...parseXml(encryption).getElementsByTagNameNS('*', 'EncryptionMethod')];
    if (methods.some((m) => !FONT_OBFUSCATION.has(m.getAttribute('Algorithm') ?? ''))) {
      throw new EngineError(
        'UNSUPPORTED_FILE_TYPE',
        'This e-book is protected with DRM, so it can only be opened in the app it was bought for.',
      );
    }
  }

  const container = read('META-INF/container.xml');
  const opfPath = container
    ? parseXml(container).getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path')
    : Object.keys(files).find((p) => p.toLowerCase().endsWith('.opf'));
  const opfText = opfPath ? read(opfPath) : null;
  if (!opfPath || !opfText) throw bad("This EPUB has no package file, so its chapters can't be found.");
  const opf = parseXml(opfText);

  const manifest = new Map<string, { path: string; type: string }>();
  for (const item of opf.getElementsByTagNameNS('*', 'item')) {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    if (id && href) manifest.set(id, { path: resolvePath(opfPath, href), type: item.getAttribute('media-type') ?? '' });
  }
  const spine = [...opf.getElementsByTagNameNS('*', 'itemref')]
    .filter((ref) => ref.getAttribute('linear') !== 'no')
    .map((ref) => manifest.get(ref.getAttribute('idref') ?? ''))
    .filter((item): item is { path: string; type: string } => Boolean(item && files[item.path]));
  if (spine.length === 0) throw bad('This EPUB has no chapters to read.');
  const chapterIndex = new Map(spine.map((item, i) => [item.path, i]));

  const images = new Map<string, EpubImage>();
  const imageNames = new Map<string, string>();
  const imageFor = (path: string): string | null => {
    const known = imageNames.get(path);
    if (known) return known;
    const data = files[path];
    if (!data) return null;
    const base = (path.split('/').pop() ?? 'image').replace(/[^\w.-]+/g, '_');
    const ext = base.split('.').pop()?.toLowerCase() ?? '';
    const name = `images/${String(images.size + 1).padStart(3, '0')}-${base}`;
    images.set(name, { bytes: data, mime: IMAGE_MIME[ext] ?? 'application/octet-stream' });
    imageNames.set(path, name);
    return name;
  };

  const chapters = spine.map((item, n) => {
    const doc = parseChapter(read(item.path) ?? '');
    const body = doc.getElementsByTagName('body')[0];
    if (!body) return { id: `c${n}`, html: '' };
    for (const el of [...body.querySelectorAll('script, style, link')]) el.remove();
    // Covers are often an <svg> wrapping one <image>: turn that into a plain <img>.
    for (const svg of [...body.getElementsByTagNameNS('*', 'svg')]) {
      const image = svg.getElementsByTagNameNS('*', 'image')[0];
      const href = image?.getAttribute('href') ?? image?.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      if (!href) continue;
      const img = doc.createElementNS(XHTML, 'img');
      img.setAttribute('src', href);
      img.setAttribute('alt', '');
      svg.replaceWith(img);
    }
    for (const img of [...body.getElementsByTagName('img')]) {
      const src = img.getAttribute('src') ?? '';
      const name = src && !hasScheme(src) ? imageFor(resolvePath(item.path, src)) : null;
      if (name) img.setAttribute('src', name);
      else img.replaceWith(doc.createTextNode(img.getAttribute('alt') ? `[${img.getAttribute('alt')}]` : ''));
    }
    // Ids from different chapters may clash once joined: prefix them, and point links at the new ids.
    for (const el of [...body.querySelectorAll('[id]')]) el.setAttribute('id', `c${n}-${el.getAttribute('id')}`);
    for (const a of [...body.getElementsByTagName('a')]) {
      const href = a.getAttribute('href');
      if (!href || hasScheme(href)) continue;
      const fragment = fragmentOf(href);
      const target = href.startsWith('#') ? n : chapterIndex.get(resolvePath(item.path, href));
      if (target === undefined) a.removeAttribute('href');
      else a.setAttribute('href', fragment ? `#c${target}-${fragment}` : `#c${target}`);
    }
    return { id: `c${n}`, html: serializeChildren(body) };
  });

  const meta = (name: string): string => text(opf.getElementsByTagNameNS(DC, name)[0]);
  return {
    title: meta('title'),
    author: [...opf.getElementsByTagNameNS(DC, 'creator')].map(text).filter(Boolean).join(', '),
    language: meta('language'),
    chapters,
    images,
  };
}

/** The children of a chapter's <body> as HTML, whichever parser read it. */
function serializeChildren(body: Element): string {
  const holder = document.createElement('div');
  for (const node of body.childNodes) holder.appendChild(document.importNode(node, true));
  return holder.innerHTML;
}

function toDataUrl(image: EpubImage): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < image.bytes.length; i += chunk) {
    binary += String.fromCharCode(...image.bytes.subarray(i, i + chunk));
  }
  return `data:${image.mime};base64,${btoa(binary)}`;
}

/** All chapters as one HTML body, each in a <section>; `src` decides what image paths become. */
export function bookBody(book: EpubBook, src: (name: string) => string = (name) => name): string {
  return book.chapters
    .map((chapter) => {
      const html = chapter.html.replace(/(<img\b[^>]*?\bsrc=")(images\/[^"]+)(")/g, (_m, a: string, name: string, b: string) => {
        return `${a}${src(name)}${b}`;
      });
      return `<section id="${chapter.id}">${html}</section>`;
    })
    .join('\n');
}

/** The whole book as one HTML body with its pictures embedded (data: URLs). */
export function bookBodyEmbedded(book: EpubBook): string {
  return bookBody(book, (name) => {
    const image = book.images.get(name);
    return image ? toDataUrl(image) : '';
  });
}

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A standalone HTML page: one file with every chapter and picture inside. */
export function bookToHtml(book: EpubBook, body = bookBodyEmbedded(book)): string {
  const title = escapeHtml(book.title || 'E-book');
  return `<!DOCTYPE html>
<html lang="${escapeHtml(book.language || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${book.author ? `<meta name="author" content="${escapeHtml(book.author)}">\n` : ''}<style>
body { max-width: 42rem; margin: 2rem auto; padding: 0 1rem; font: 1.05rem/1.65 Georgia, 'Times New Roman', serif; color: #1f1f1f; }
img { max-width: 100%; height: auto; }
section + section { margin-top: 3rem; border-top: 1px solid #ddd; padding-top: 2rem; }
@media (prefers-color-scheme: dark) { body { background: #161616; color: #e6e6e6; } section + section { border-color: #333; } }
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

/** The book as Markdown. Pictures stay as `images/<name>` paths next to the .md file. */
export function bookToMarkdown(book: EpubBook): string {
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
  // Section wrappers and empty anchors only add noise.
  turndown.addRule('anchorsWithoutText', {
    filter: (node) => node.nodeName === 'A' && !node.textContent?.trim() && !node.querySelector('img'),
    replacement: () => '',
  });
  const header = [book.title ? `# ${book.title}` : '', book.author ? `*${book.author}*` : ''].filter(Boolean).join('\n\n');
  const body = book.chapters
    .map((chapter) => turndown.turndown(bookBody({ ...book, chapters: [chapter] })).trim())
    .filter(Boolean)
    .join('\n\n---\n\n');
  return `${header ? `${header}\n\n---\n\n` : ''}${body}\n`;
}

// ---------- Markdown to EPUB ----------

const xmlEscape = escapeHtml;

/** XHTML for a list of nodes, as an EPUB chapter needs it (well-formed XML). */
function toXhtml(nodes: Node[]): string {
  const serializer = new XMLSerializer();
  return nodes
    .map((node) => serializer.serializeToString(node))
    .join('')
    .replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '');
}

function chapterDocument(title: string, body: string, language: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${xmlEscape(language)}" lang="${xmlEscape(language)}">
<head><meta charset="utf-8"/><title>${xmlEscape(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${body}
</body>
</html>
`;
}

const EPUB_CSS = `body { font-family: serif; line-height: 1.5; }
h1, h2, h3 { line-height: 1.25; }
img { max-width: 100%; }
pre { white-space: pre-wrap; font-size: 0.9em; }
table { border-collapse: collapse; }
th, td { border: 1px solid #999; padding: 0.2em 0.4em; }
`;

/**
 * Build an EPUB 3 from clean HTML (markdownToSafeHtml). A new chapter starts
 * at each top-level heading when there is more than one; embedded data:
 * pictures become image files in the book.
 */
export function htmlToEpub(safeHtml: string, meta: { title: string; author?: string; language?: string }): Uint8Array {
  const language = meta.language || 'en';
  const doc = new DOMParser().parseFromString(`<body>${safeHtml}</body>`, 'text/html');
  const files: Zippable = {};
  const manifest: string[] = [];

  let imageCount = 0;
  for (const img of [...doc.body.querySelectorAll('img')]) {
    const decoded = decodeDataUrl(img.getAttribute('src') ?? '');
    const ext = Object.entries(IMAGE_MIME).find(([, mime]) => mime === decoded?.mime)?.[0];
    if (!decoded || !ext) {
      img.remove();
      continue;
    }
    imageCount++;
    const name = `images/image${imageCount}.${ext === 'jpeg' ? 'jpg' : ext}`;
    files[`OEBPS/${name}`] = decoded.bytes;
    manifest.push(`<item id="img${imageCount}" href="${name}" media-type="${decoded.mime}"/>`);
    img.setAttribute('src', name);
    if (!img.hasAttribute('alt')) img.setAttribute('alt', '');
  }

  // Split at h1 when there are several; otherwise one chapter.
  const nodes = [...doc.body.childNodes];
  const splitAt = nodes.filter((n) => n.nodeName === 'H1').length > 1 ? 'H1' : null;
  const groups: Node[][] = [[]];
  for (const node of nodes) {
    if (splitAt && node.nodeName === splitAt && (groups[groups.length - 1]?.length ?? 0) > 0) groups.push([]);
    groups[groups.length - 1]?.push(node);
  }
  const chapters = groups
    .filter((group) => group.some((n) => n.textContent?.trim() || (n as Element).querySelector?.('img')))
    .map((group, i) => {
      const heading = group.find((n) => /^H[1-3]$/.test(n.nodeName))?.textContent?.trim();
      return { file: `chapter${i + 1}.xhtml`, title: heading || (i === 0 ? meta.title : `Chapter ${i + 1}`), body: toXhtml(group) };
    });
  if (chapters.length === 0) throw bad('There is nothing to put in the e-book.');

  for (const [i, chapter] of chapters.entries()) {
    files[`OEBPS/${chapter.file}`] = strToU8(chapterDocument(chapter.title, chapter.body, language));
    manifest.push(`<item id="ch${i + 1}" href="${chapter.file}" media-type="application/xhtml+xml"/>`);
  }
  files['OEBPS/style.css'] = strToU8(EPUB_CSS);
  files['OEBPS/nav.xhtml'] = strToU8(
    chapterDocument(
      meta.title,
      `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${chapters
        .map((c) => `<li><a href="${c.file}">${xmlEscape(c.title)}</a></li>`)
        .join('')}</ol></nav>`,
      language,
    ),
  );
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now());
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  files['OEBPS/content.opf'] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="${xmlEscape(language)}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:${id}</dc:identifier>
    <dc:title>${xmlEscape(meta.title)}</dc:title>
    ${meta.author ? `<dc:creator>${xmlEscape(meta.author)}</dc:creator>` : ''}
    <dc:language>${xmlEscape(language)}</dc:language>
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
    ${manifest.join('\n    ')}
  </manifest>
  <spine>
    ${chapters.map((_c, i) => `<itemref idref="ch${i + 1}"/>`).join('\n    ')}
  </spine>
</package>
`);
  files['META-INF/container.xml'] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`);
  // The mimetype file must come first and be stored uncompressed.
  return zipSync({ mimetype: [strToU8('application/epub+zip'), { level: 0 }], ...files });
}
