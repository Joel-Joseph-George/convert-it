import type { ToolDefinition } from '../registry/types';
import { FORMAT_PAIRS, pairIntro, pairTitle, type FormatPair } from './formatPairs';

/**
 * Static HTML per tool for search engines and link previews. The app is a
 * single-page app, so without this every URL serves the same generic page.
 * Used by the Vite build (see vite.config.ts) to write dist/tools/<id>/index.html,
 * sitemap.xml and robots.txt. No framework involved: each page is the built
 * index.html with that tool's title, description, canonical URL and Open Graph tags.
 */

export const SITE_NAME = 'ConvertIt';
export const DEFAULT_SITE_URL = 'https://convert-it.site';
/** The link preview picture (1200 × 630) in public/, for WhatsApp, LinkedIn, X and the like. */
export const SHARE_IMAGE = '/og-image.png';

export interface PageMeta {
  /** Path on the site, e.g. "/tools/pdf-to-word". */
  path: string;
  title: string;
  description: string;
  /** Where search engines should index this content (differs for old redirected URLs). */
  canonicalPath: string;
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Tab and search-result title for a tool. Also used by the app when you navigate in it. */
export function toolTitle(tool: ToolDefinition): string {
  return `${tool.name} — ${tool.engine.kind === 'browser' ? 'free, no upload' : 'free'} | ${SITE_NAME}`;
}

export function toolDescription(tool: ToolDefinition): string {
  const privacy =
    tool.engine.kind === 'browser'
      ? ' Runs in your browser: your files never leave your device. Free, no sign-up, no ads.'
      : ' Free, no sign-up, no ads.';
  return tool.description.replace(/\s*$/, '') + privacy;
}

export const allToolsTitle = (count: number): string => `All tools — ${count} free file tools | ${SITE_NAME}`;

export const HOME_META: Omit<PageMeta, 'path' | 'canonicalPath'> = {
  title: `${SITE_NAME} — Edit photos and convert files in your browser`,
  description:
    'Free, ad-free file converter and photo editor that runs in your browser. Convert PDF, Word, Excel, images, audio and video without uploading your files.',
};

export const OPEN_FILES_META: Omit<PageMeta, 'path' | 'canonicalPath'> = {
  title: `Open files from other apps | ${SITE_NAME}`,
  description: `Open a PDF, photo or document from WhatsApp, Files or your desktop straight in ${SITE_NAME}: how it works on Android, computers, iPhone and iPad.`,
};

/** Tab and search-result title for a format page ("PNG to WebP"). */
export function pairPageTitle(pair: FormatPair): string {
  return `${pairTitle(pair)} — free converter, no upload | ${SITE_NAME}`;
}

export function pairDescription(pair: FormatPair): string {
  return `${pairIntro(pair)} Free, no sign-up, no ads.`;
}

export function pageMetas(tools: ToolDefinition[], redirects: Readonly<Record<string, string>>): PageMeta[] {
  const byId = new Map(tools.map((t) => [t.id, t]));
  const pages: PageMeta[] = [
    { path: '/', canonicalPath: '/', ...HOME_META },
    {
      path: '/tools',
      canonicalPath: '/tools',
      title: allToolsTitle(tools.length),
      description: `Every ${SITE_NAME} tool: PDF, images, documents, data, text, audio and video. Most run entirely in your browser, so your files never leave your device.`,
    },
    { path: '/help/open-files', canonicalPath: '/help/open-files', ...OPEN_FILES_META },
  ];
  for (const tool of tools) {
    pages.push({
      path: `/tools/${tool.id}`,
      canonicalPath: `/tools/${tool.id}`,
      title: toolTitle(tool),
      description: toolDescription(tool),
    });
  }
  for (const pair of FORMAT_PAIRS) {
    if (!byId.has(pair.toolId)) continue;
    const path = `/convert/${pair.slug}`;
    pages.push({ path, canonicalPath: path, title: pairPageTitle(pair), description: pairDescription(pair) });
  }
  // Old URLs (e.g. merge-pdf) keep working and point search engines at the tool that replaced them.
  for (const [oldId, newId] of Object.entries(redirects)) {
    const tool = byId.get(newId);
    if (!tool || byId.has(oldId)) continue;
    pages.push({
      path: `/tools/${oldId}`,
      canonicalPath: `/tools/${newId}`,
      title: toolTitle(tool),
      description: toolDescription(tool),
    });
  }
  return pages;
}

/** The built index.html with this page's title and meta tags. */
export function renderPage(indexHtml: string, page: PageMeta, siteUrl: string): string {
  const base = siteUrl.replace(/\/+$/, '');
  const url = base + (page.canonicalPath === '/' ? '/' : page.canonicalPath);
  const title = escapeHtml(page.title);
  const description = escapeHtml(page.description);
  const tags = [
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${base}${SHARE_IMAGE}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="ConvertIt: convert and edit files in your browser" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ');

  let html = indexHtml;
  const replace = (pattern: RegExp, value: string): void => {
    if (!pattern.test(html)) throw new Error(`index.html has no match for ${pattern}`);
    html = html.replace(pattern, value);
  };
  replace(/<title>[\s\S]*?<\/title>/, `<title>${title}</title>`);
  replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, `<meta name="description" content="${description}" />`);
  // Drop tags a previous run (or the source page) may already have, then add this page's.
  html = html.replace(/\s*<link rel="canonical"[^>]*>|\s*<meta (?:property="og:|name="twitter:)[^>]*>/g, '');
  replace(/\s*<\/head>/, `\n    ${tags}\n  </head>`);
  return html;
}

export function sitemapXml(pages: PageMeta[], siteUrl: string): string {
  const base = siteUrl.replace(/\/+$/, '');
  const urls = pages
    .filter((p) => p.path === p.canonicalPath)
    .map((p) => `  <url><loc>${base}${p.path === '/' ? '/' : p.path}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

export function robotsTxt(siteUrl: string): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl.replace(/\/+$/, '')}/sitemap.xml\n`;
}

/** Output file for a page path: "/" → index.html, "/tools/x" → tools/x/index.html. */
export function outputFile(path: string): string {
  return path === '/' ? 'index.html' : `${path.replace(/^\/+/, '')}/index.html`;
}
