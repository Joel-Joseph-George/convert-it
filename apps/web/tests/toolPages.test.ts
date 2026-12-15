import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TOOLS, TOOL_REDIRECTS, getToolById } from '@/features/registry/tools';
import {
  outputFile,
  pageMetas,
  renderPage,
  robotsTxt,
  sitemapXml,
  toolDescription,
  toolTitle,
} from '@/features/seo/toolPages';

const indexHtml = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
const SITE = 'https://example.test';
const pages = pageMetas(TOOLS, TOOL_REDIRECTS);

describe('static tool pages', () => {
  it('makes one page per tool, the home page, All tools, and every old redirected URL', () => {
    const paths = pages.map((p) => p.path);
    expect(paths).toContain('/');
    expect(paths).toContain('/tools');
    for (const tool of TOOLS) expect(paths).toContain(`/tools/${tool.id}`);
    for (const old of Object.keys(TOOL_REDIRECTS)) expect(paths).toContain(`/tools/${old}`);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("writes the tool's title, description, canonical and Open Graph tags", () => {
    const tool = getToolById('pdf-to-word');
    if (!tool) throw new Error('missing tool');
    const page = pages.find((p) => p.path === '/tools/pdf-to-word');
    if (!page) throw new Error('missing page');
    const html = renderPage(indexHtml, page, SITE);
    expect(html).toContain(`<title>${toolTitle(tool)}</title>`);
    expect(html).toContain(`<meta name="description" content="${toolDescription(tool)}" />`);
    expect(html).toContain('<link rel="canonical" href="https://example.test/tools/pdf-to-word" />');
    expect(html).toContain('<meta property="og:url" content="https://example.test/tools/pdf-to-word" />');
    expect(html).toContain('<meta property="og:image" content="https://example.test/og-image.png" />');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    // Only one title and description, and the app still boots from the same script.
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html.match(/name="description"/g)).toHaveLength(1);
    expect(html).toContain('<div id="root"></div>');
    expect(html).toContain('src="/src/main.tsx"');
  });

  it('says a browser tool never uploads, and does not say it for a server tool', () => {
    const browser = getToolById('compress-pdf');
    const server = getToolById('chat-pdf');
    if (!browser || !server) throw new Error('missing tool');
    expect(toolDescription(browser)).toMatch(/never leave your device/);
    expect(toolDescription(server)).not.toMatch(/never leave/);
    expect(toolTitle(browser)).toMatch(/no upload/);
    expect(toolTitle(server)).not.toMatch(/no upload/);
  });

  it('points an old URL at the tool that replaced it', () => {
    const page = pages.find((p) => p.path === '/tools/merge-pdf');
    expect(page?.canonicalPath).toBe('/tools/pdf-editor');
    if (!page) return;
    expect(renderPage(indexHtml, page, SITE)).toContain('href="https://example.test/tools/pdf-editor"');
  });

  it('escapes quotes and angle brackets in text', () => {
    const page = { path: '/x', canonicalPath: '/x', title: 'A "B" <C>', description: 'D & E' };
    const html = renderPage(indexHtml, page, SITE);
    expect(html).toContain('<title>A &quot;B&quot; &lt;C&gt;</title>');
    expect(html).toContain('content="D &amp; E"');
  });

  it('can run twice on the same page without duplicating tags', () => {
    const page = pages[0];
    if (!page) throw new Error('no pages');
    const twice = renderPage(renderPage(indexHtml, page, SITE), page, SITE);
    expect(twice.match(/rel="canonical"/g)).toHaveLength(1);
    expect(twice.match(/og:title/g)).toHaveLength(1);
  });

  it('lists canonical pages in the sitemap and points robots.txt at it', () => {
    const xml = sitemapXml(pages, SITE + '/');
    expect(xml).toContain('<loc>https://example.test/</loc>');
    expect(xml).toContain('<loc>https://example.test/tools/pdf-to-word</loc>');
    expect(xml).not.toContain('/tools/merge-pdf<');
    expect(robotsTxt(SITE)).toContain('Sitemap: https://example.test/sitemap.xml');
  });

  it('maps page paths to files', () => {
    expect(outputFile('/')).toBe('index.html');
    expect(outputFile('/tools')).toBe('tools/index.html');
    expect(outputFile('/tools/pdf-to-word')).toBe('tools/pdf-to-word/index.html');
  });
});

describe('site address (#124)', () => {
  it('every page, the sitemap and robots.txt point at convert-it.site, never the old vercel.app address', async () => {
    const { DEFAULT_SITE_URL, pageMetas, renderPage, robotsTxt, sitemapXml } = await import('@/features/seo/toolPages');
    const { TOOLS, TOOL_REDIRECTS } = await import('@/features/registry/tools');
    expect(DEFAULT_SITE_URL).toBe('https://convert-it.site');
    const pages = pageMetas(TOOLS, TOOL_REDIRECTS);
    const shell = '<html><head><title>x</title><meta name="description" content="x" /></head><body></body></html>';
    const all = [...pages.map((p) => renderPage(shell, p, DEFAULT_SITE_URL)), sitemapXml(pages, DEFAULT_SITE_URL), robotsTxt(DEFAULT_SITE_URL)].join('\n');
    expect(all).not.toContain('vercel.app');
    expect(robotsTxt(DEFAULT_SITE_URL)).toContain('Sitemap: https://convert-it.site/sitemap.xml');
  });

  it('the share picture exists and is 1200 × 630', () => {
    const png = readFileSync(resolve(__dirname, '../public/og-image.png'));
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });
});

describe('Content Security Policy (#118)', () => {
  const vercel = JSON.parse(readFileSync(resolve(__dirname, '../vercel.json'), 'utf8')) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const csp = vercel.headers.find((h) => h.source === '/(.*)')?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
  const directive = (name: string): string => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '';

  it('sends a policy that keeps files from leaving: only the site and the API can be contacted', () => {
    expect(directive('default-src')).toBe("default-src 'self'");
    expect(directive('connect-src')).toBe("connect-src 'self' https://convert-it-us.onrender.com blob: data:");
    expect(directive('frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(directive('object-src')).toBe("object-src 'none'");
  });

  it('allows no inline scripts, and no page has any (the live policy would block them)', () => {
    expect(directive('script-src')).not.toContain('unsafe-inline');
    const pages = pageMetas(TOOLS, TOOL_REDIRECTS).map((p) => renderPage(indexHtml, p, SITE));
    for (const html of [indexHtml, ...pages]) {
      for (const tag of html.match(/<script\b[^>]*>/g) ?? []) expect(tag).toMatch(/\ssrc=/);
    }
  });
});

