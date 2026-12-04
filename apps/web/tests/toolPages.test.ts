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
    expect(html).toContain('<meta property="og:image" content="https://example.test/icons/icon-512.png" />');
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
