/** Helpers for the Markdown editor's exports. */

/** The first heading's text, for the HTML title and file names. */
export function titleOf(markdown: string): string {
  const atx = /^#{1,6}[ \t]+(.+?)[ \t#]*$/m.exec(markdown);
  if (atx?.[1]) return atx[1].replace(/[*_`[\]]/g, '').trim();
  const setext = /^(.+)\n=+[ \t]*$/m.exec(markdown);
  return setext?.[1]?.trim() ?? '';
}

/** A safe file name stem from a title: "My Notes: draft" → "My Notes - draft". */
export function fileStem(title: string, fallback = 'document'): string {
  const stem = title
    .replace(/[/\\?%*:|"<>]/g, ' - ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .slice(0, 80);
  return stem || fallback;
}

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const STYLES = `
body { max-width: 46rem; margin: 2rem auto; padding: 0 1.25rem; font: 16px/1.6 -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif; color: #1f1f1f; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.6em 0 0.6em; }
h1 { border-bottom: 1px solid #ddd; padding-bottom: 0.25em; }
h2 { border-bottom: 1px solid #eee; padding-bottom: 0.2em; }
a { color: #1f4f99; }
code { font-family: 'JetBrains Mono', Menlo, Consolas, monospace; font-size: 0.9em; background: #f3f3f3; padding: 0.1em 0.3em; border-radius: 3px; }
pre { background: #f6f6f6; border: 1px solid #e4e4e4; border-radius: 4px; padding: 0.75rem 1rem; overflow: auto; }
pre code { background: none; padding: 0; }
blockquote { margin: 0 0 1em; padding: 0.1em 1em; color: #4a4a4a; border-left: 3px solid #d0d0d0; }
table { border-collapse: collapse; }
th, td { border: 1px solid #d6d6d6; padding: 0.35em 0.7em; text-align: left; }
th { background: #f3f3f3; }
img { max-width: 100%; }
hr { border: 0; border-top: 1px solid #ddd; margin: 2em 0; }
`.trim();

/**
 * A complete HTML page around already-sanitised HTML (from markdownToSafeHtml),
 * with a strict Content-Security-Policy so the saved file can't run scripts or
 * load anything from the internet even if it is opened in a browser.
 */
export function standaloneHtml(safeBody: string, title: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${escapeHtml(title || 'Document')}</title>
<style>
${STYLES}
</style>
</head>
<body>
${safeBody}
</body>
</html>
`;
}

export const SAMPLE = `# Welcome to the Markdown editor

Write on the left and see the result on the right. Your text stays in this browser.

## What you can use

- **Bold**, *italic*, \`code\` and [links](https://example.com)
- Lists, including task lists:
  - [x] Write the draft
  - [ ] Export as PDF
- Tables:

| Format | Good for |
| --- | --- |
| Markdown | Keeping editing |
| HTML | Web pages |
| PDF | Sharing and printing |

> Quotes look like this.

\`\`\`js
console.log('Code blocks keep their spacing');
\`\`\`
`;
