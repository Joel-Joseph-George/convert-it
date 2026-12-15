/**
 * Text to PDF and HTML to PDF: both are typeset by `htmlToPdf` (Markdown to
 * PDF's engine). Plain text is escaped and kept line for line; HTML goes
 * through `sanitizeHtml` first, so no script runs and nothing is fetched.
 */

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Plain text as HTML paragraphs: a blank line starts a new paragraph, single
 * line breaks and runs of spaces are kept as typed, and tabs become four
 * spaces. Each paragraph is its own block so pages can break between lines.
 */
export function textToHtml(text: string): string {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/\f/g, '\n\n');
  return clean
    .split(/\n[ \t]*\n/)
    .filter((para) => para.trim() !== '')
    .map((para) => `<p class="plain">${escapeHtml(para.replace(/^\n+|\n+$/g, ''))}</p>`)
    .join('\n');
}

/** Styles that keep plain text's spacing and line breaks. */
export function plainTextCss(fontSize: number): string {
  const size = Math.min(28, Math.max(7, Number.isFinite(fontSize) ? fontSize : 12));
  // Points to CSS pixels (96 / 72).
  const px = Math.round(size * (4 / 3) * 10) / 10;
  return `.md-pdf p.plain { white-space: pre-wrap; font-size: ${px}px; line-height: 1.45; margin: 0 0 0.8em; }`;
}

/** The <body> of an HTML document (or the whole text if it has none), and its <title>. */
export function htmlBody(html: string): { body: string; title: string } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return { body: doc.body?.innerHTML ?? '', title: doc.title?.trim() ?? '' };
}
