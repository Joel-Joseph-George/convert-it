// Renders ConvertIt's share pictures from HTML with Playwright's Chromium:
//   node scripts/share-images.mjs
// public/og-image.png (1200 × 630) is the link preview for every page.
// Edit the templates below and run it again; the PNGs are committed.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const fontDir = path.join(path.dirname(require.resolve('@fontsource/inter/package.json')), 'files');
const font = (weight) =>
  `@font-face{font-family:Inter;font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(
    path.join(fontDir, `inter-latin-${weight}-normal.woff2`),
  ).toString('base64')}) format('woff2')}`;

/** The arrows of the app's wordmark (lucide ArrowLeftRight). */
const LOGO = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/></svg>`;

export const BASE_CSS = `${[400, 500, 600, 700].map(font).join('')}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Inter,sans-serif;background:#0c0a09;color:#fafaf9;-webkit-font-smoothing:antialiased}
.frame{position:relative;overflow:hidden;width:100vw;height:100vh;background:
  radial-gradient(ellipse 60% 55% at 85% 10%,rgba(99,102,241,.32),transparent 70%),
  radial-gradient(ellipse 50% 45% at 5% 100%,rgba(129,140,248,.16),transparent 70%),#0c0a09}
.grid{position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);background-size:48px 48px;mask-image:radial-gradient(ellipse at 70% 30%,#000 20%,transparent 75%)}
.brand{display:flex;align-items:center;gap:.5em;font-weight:600}
.mark{display:flex;align-items:center;justify-content:center;border-radius:.3em;background:rgba(129,140,248,.14);color:#818cf8}
.mark svg{width:58%;height:58%}
.it{color:#818cf8}
h1{font-weight:700;letter-spacing:-.035em;line-height:1.02}
h1 em{font-style:normal;color:#a5b4fc}
.sub{color:#a8a29e;line-height:1.4}
.chips{display:flex;flex-wrap:wrap;gap:.5em}
.chip{border:1px solid #292524;background:rgba(28,25,23,.8);color:#e7e5e4;border-radius:999px;padding:.35em .8em;font-weight:500}
.url{font-weight:600;color:#fafaf9}
.dot{display:inline-block;width:.5em;height:.5em;border-radius:50%;background:#22c55e;margin-right:.45em;vertical-align:middle}
`;

export const brand = (size) =>
  `<div class="brand" style="font-size:${size}px"><div class="mark" style="width:${size * 1.45}px;height:${size * 1.45}px">${LOGO}</div><span>Convert<span class="it">It</span></span></div>`;

export const CATEGORIES = ['PDF', 'Images', 'Video & Audio', 'Documents', 'Data', 'Text', 'Files', 'Utilities'];

const og = `<div class="frame"><div class="grid"></div>
<div style="position:absolute;inset:64px 72px;display:flex;flex-direction:column;justify-content:space-between">
  ${brand(30)}
  <div>
    <h1 style="font-size:76px;max-width:960px">Convert and edit files<br><em>right in your browser.</em></h1>
    <p class="sub" style="font-size:28px;margin-top:22px;max-width:900px">Free tools for PDF, photos, video, audio and documents. Nothing is uploaded: your files never leave your device.</p>
  </div>
  <div style="display:flex;align-items:center;justify-content:space-between">
    <div class="chips" style="font-size:19px">${['No uploads', 'No ads', 'No sign-up', 'Installs as an app'].map((c) => `<span class="chip">${c}</span>`).join('')}</div>
    <div class="url" style="font-size:26px"><span class="dot"></span>convert-it.site</div>
  </div>
</div></div>`;

/** Render one HTML body at width × height into `out`. */
export async function render(browser, html, width, height, out) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head><style>${BASE_CSS}</style></head><body>${html}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out, type: 'png' });
  await page.close();
  console.log(`wrote ${path.relative(process.cwd(), out)} (${width}×${height})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const browser = await chromium.launch();
  await render(browser, og, 1200, 630, path.join(here, '..', 'public', 'og-image.png'));
  await browser.close();
}
