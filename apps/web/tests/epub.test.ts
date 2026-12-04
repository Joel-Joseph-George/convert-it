import { describe, it, expect } from 'vitest';
import { strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { bookBody, bookToHtml, bookToMarkdown, htmlToEpub, readEpub, resolvePath } from '@/features/engines/ebook/epub';
import { epubEngine, markdownEpubEngine } from '@/features/engines/ebook/engines';
import { markdownToSafeHtml } from '@/features/engines/pdf/markdownPdf';

/** A tiny but realistic EPUB: OPF in a subfolder, chapters out of file order, an SVG cover, a link between chapters. */
function sampleEpub(extra: Zippable = {}): Uint8Array {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const chapter = (body: string) =>
    strToU8(`<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title><style>p{}</style></head><body>${body}</body></html>`);
  return zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
    'OEBPS/content.opf': strToU8(`<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>The Test Book</dc:title><dc:creator>Ada Writer</dc:creator><dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="cover" href="Text/cover.xhtml" media-type="application/xhtml+xml"/>
    <item id="b" href="Text/b.xhtml" media-type="application/xhtml+xml"/>
    <item id="a" href="Text/a.xhtml" media-type="application/xhtml+xml"/>
    <item id="img" href="Images/cover%20art.png" media-type="image/png"/>
  </manifest>
  <spine><itemref idref="cover"/><itemref idref="a"/><itemref idref="b"/></spine>
</package>`),
    'OEBPS/Text/cover.xhtml': chapter(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="../Images/cover%20art.png"/></svg>',
    ),
    'OEBPS/Text/a.xhtml': chapter('<h1 id="start">Chapter One</h1><p>It begins. <a href="b.xhtml#end">Skip to the end</a>.</p><script>alert(1)</script>'),
    'OEBPS/Text/b.xhtml': chapter('<h1>Chapter Two</h1><p id="end">The <em>end</em>. <a href="https://example.com">Web</a></p>'),
    'OEBPS/Images/cover art.png': png,
    ...extra,
  });
}

describe('EPUB reader', () => {
  it('resolves paths inside the book', () => {
    expect(resolvePath('OEBPS/Text/a.xhtml', '../Images/x%20y.png')).toBe('OEBPS/Images/x y.png');
    expect(resolvePath('OEBPS/Text/a.xhtml', 'b.xhtml#end')).toBe('OEBPS/Text/b.xhtml');
    expect(resolvePath('OEBPS/content.opf', 'Text/a.xhtml')).toBe('OEBPS/Text/a.xhtml');
  });

  it('reads the title, author and chapters in spine order, and keeps pictures', () => {
    const book = readEpub(sampleEpub());
    expect(book.title).toBe('The Test Book');
    expect(book.author).toBe('Ada Writer');
    expect(book.chapters).toHaveLength(3);
    const html = bookBody(book);
    expect(html.indexOf('Chapter One')).toBeLessThan(html.indexOf('Chapter Two'));
    expect(html).not.toContain('<script');
    // The SVG cover became a plain picture pointing at the extracted image.
    expect([...book.images.keys()]).toEqual(['images/001-cover_art.png']);
    expect(html).toContain('src="images/001-cover_art.png"');
    // The link to another chapter now points inside the joined book.
    expect(html).toContain('href="#c2-end"');
    expect(html).toContain('id="c2-end"');
    expect(html).toContain('href="https://example.com"');
  });

  it('writes a standalone HTML page with the pictures embedded', () => {
    const page = bookToHtml(readEpub(sampleEpub()));
    expect(page).toContain('<title>The Test Book</title>');
    expect(page).toMatch(/src="data:image\/png;base64,/);
    expect(page).not.toContain('images/001');
  });

  it('writes Markdown with headings, emphasis and image paths', () => {
    const md = bookToMarkdown(readEpub(sampleEpub()));
    expect(md.startsWith('# The Test Book\n\n*Ada Writer*')).toBe(true);
    expect(md).toContain('# Chapter One');
    expect(md).toContain('The _end_.');
    expect(md).toContain('](images/001-cover_art.png)');
  });

  it('refuses DRM-protected books but accepts obfuscated fonts', () => {
    const encryption = (algorithm: string) =>
      strToU8(
        `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${algorithm}"/></enc:EncryptedData></encryption>`,
      );
    expect(() => readEpub(sampleEpub({ 'META-INF/encryption.xml': encryption('http://www.w3.org/2001/04/xmlenc#aes128-cbc') }))).toThrow(/DRM/);
    expect(readEpub(sampleEpub({ 'META-INF/encryption.xml': encryption('http://www.idpf.org/2008/embedding') })).chapters).toHaveLength(3);
  });

  it('explains files that are not EPUBs', () => {
    expect(() => readEpub(strToU8('not a zip'))).toThrow(/isn't an EPUB/);
    expect(() => readEpub(zipSync({ 'hello.txt': strToU8('hi') }))).toThrow(/package file/);
  });
});

describe('Markdown to EPUB', () => {
  it('builds a valid EPUB 3 that reads back, one chapter per top-level heading', () => {
    const md = '# First\n\nHello **world**.\n\n# Second\n\n- one\n- two\n\nLine<br>break';
    const bytes = htmlToEpub(markdownToSafeHtml(md), { title: 'My Notes', author: 'Me', language: 'en' });
    const files = unzipSync(bytes);
    // mimetype first and stored, as readers require.
    expect(Object.keys(files)[0]).toBe('mimetype');
    expect(new TextDecoder().decode(bytes.subarray(30, 38))).toBe('mimetype');
    expect(new TextDecoder().decode(bytes.subarray(38, 58))).toBe('application/epub+zip');
    // Chapters are well-formed XHTML.
    const chapter = new TextDecoder().decode(files['OEBPS/chapter2.xhtml']);
    const parsed = new DOMParser().parseFromString(chapter, 'application/xhtml+xml');
    expect(parsed.getElementsByTagName('parsererror')).toHaveLength(0);
    const book = readEpub(bytes);
    expect(book.title).toBe('My Notes');
    expect(book.author).toBe('Me');
    expect(book.chapters).toHaveLength(2);
    expect(bookBody(book)).toContain('<strong>world</strong>');
  });

  it('puts embedded pictures into the book as files', () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const bytes = htmlToEpub(markdownToSafeHtml(`# Pic\n\n![dot](data:image/png;base64,${png})`), { title: 'Pic' });
    const files = unzipSync(bytes);
    expect(files['OEBPS/images/image1.png']?.length).toBeGreaterThan(20);
    expect(new TextDecoder().decode(files['OEBPS/content.opf'])).toContain('href="images/image1.png" media-type="image/png"');
  });

  it('runs through the engines', async () => {
    const ctx = { onProgress: () => {} };
    const [epub] = await markdownEpubEngine.run([new File(['# Title From Heading\n\nBody'], 'notes.md')], { title: '', author: '', language: 'en' }, 'epub', ctx);
    expect(epub?.filename).toBe('notes.epub');
    const book = readEpub(new Uint8Array(await (epub as { blob: Blob }).blob.arrayBuffer()));
    expect(book.title).toBe('Title From Heading');

    const input = new File([sampleEpub() as BlobPart], 'book.epub', { type: 'application/epub+zip' });
    const [md] = await epubEngine.run([input], {}, 'md', ctx);
    expect(md?.filename).toBe('book_markdown.zip');
    const zipped = unzipSync(new Uint8Array(await (md as { blob: Blob }).blob.arrayBuffer()));
    expect(Object.keys(zipped).sort()).toEqual(['book.md', 'images/001-cover_art.png']);
    const [html] = await epubEngine.run([input], {}, 'html', ctx);
    expect(html?.filename).toBe('book.html');
  });
});
