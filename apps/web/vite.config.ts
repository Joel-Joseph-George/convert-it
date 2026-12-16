import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { TanStackRouterVite } from '@tanstack/router-plugin/vite';
import type { Plugin } from 'vite';
import { vendorPaths } from './scripts/vendor-paths.mjs';
import { TOOLS, TOOL_REDIRECTS } from './src/features/registry/tools';
import {
  DEFAULT_SITE_URL,
  outputFile,
  pageMetas,
  renderPage,
  robotsTxt,
  sitemapXml,
} from './src/features/seo/toolPages';

// onnxruntime-web references its wasm via `new URL(..., import.meta.url)`, so Vite
// emits a 26 MB copy into /assets. It is never fetched: configureLocalOnnx always
// sets wasmPaths to /vendor/onnx. Drop the copy to keep each deployment smaller.
function dropBundledOnnxWasm(): Plugin {
  return {
    name: 'drop-bundled-onnx-wasm',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const name of Object.keys(bundle)) {
        if (/^assets\/ort-wasm-.*\.wasm$/.test(name))
          Reflect.deleteProperty(bundle, name);
      }
    },
  };
}

// One static HTML page per tool (own title, description, canonical and Open
// Graph tags) plus sitemap.xml and robots.txt, so search engines and link
// previews see each tool. The app itself is unchanged: every page boots the SPA.
function toolPages(): Plugin {
  return {
    name: 'tool-pages',
    apply: 'build',
    // After Vite's own HTML plugin has put the built index.html in the bundle.
    enforce: 'post',
    generateBundle(_options, bundle) {
      const index = bundle['index.html'];
      if (!index || index.type !== 'asset') return;
      const html = String(index.source);
      const siteUrl = process.env.SITE_URL || DEFAULT_SITE_URL;
      const pages = pageMetas(TOOLS, TOOL_REDIRECTS);
      for (const page of pages) {
        const source = renderPage(html, page, siteUrl);
        if (page.path === '/') index.source = source;
        else this.emitFile({ type: 'asset', fileName: outputFile(page.path), source });
      }
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(pages, siteUrl) });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(siteUrl) });
    },
  };
}

// public/sw.js is copied as-is; stamp it with an id made from this build's file
// names, so each deploy changes the worker and open tabs get the update prompt.
function stampServiceWorker(): Plugin {
  let buildId = '';
  let outDir = 'dist';
  return {
    name: 'stamp-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      buildId = createHash('sha256').update(Object.keys(bundle).sort().join('\n')).digest('hex').slice(0, 12);
    },
    closeBundle() {
      const file = path.join(outDir, 'sw.js');
      if (!buildId || !existsSync(file)) return;
      writeFileSync(file, readFileSync(file, 'utf8').replace('__BUILD_ID__', buildId));
    },
  };
}

/**
 * The security headers Vercel sends (vercel.json, source "/(.*)"), so the dev
 * server and `vite preview` run every e2e test under the same Content Security
 * Policy as the live site. The dev server alone also allows inline scripts,
 * which Vite needs for hot reload and React Refresh; a unit test checks that
 * the built pages have no inline scripts.
 */
function siteHeaders(mode: 'dev' | 'preview'): Record<string, string> {
  const config = JSON.parse(readFileSync(path.resolve(__dirname, 'vercel.json'), 'utf8')) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const all = config.headers.find((h) => h.source === '/(.*)')?.headers ?? [];
  const out: Record<string, string> = {};
  for (const { key, value: live } of all) {
    // Locally the API runs on port 8000 (apiClient's default).
    const value = key === 'Content-Security-Policy' ? live.replace('connect-src ', 'connect-src http://localhost:8000 http://127.0.0.1:8000 ') : live;
    out[key] =
      mode === 'dev' && key === 'Content-Security-Policy'
        ? value.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace('; upgrade-insecure-requests', '')
        : key === 'Content-Security-Policy'
          ? value.replace('; upgrade-insecure-requests', '')
          : value;
  }
  return out;
}

// https://vitejs.dev/config/
export default defineConfig({
  define: { __VENDOR__: JSON.stringify(vendorPaths()) },
  worker: { format: 'es', plugins: () => [dropBundledOnnxWasm()] },
  optimizeDeps: {
    // Pre-bundled up front so the first visit to these tools doesn't reload the page.
    include: ['@huggingface/transformers', 'qrcode', 'yaml', 'diff', 'pptxgenjs', 'utif2'],
    // Pre-bundling breaks ffmpeg.wasm's worker URL, so load() never resolves in dev.
    // @jsquash/avif finds its .wasm next to its own files the same way.
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', '@jsquash/avif'],
  },
  plugins: [
    TanStackRouterVite({
      routesDirectory: './src/routes',
      generatedRouteTree: './src/routeTree.gen.ts',
      // Each page's code loads when it is opened, so the home page paints sooner on phones.
      autoCodeSplitting: true,
      // The home page stays in the main bundle: it is the first paint for most visits.
      codeSplittingOptions: { splitBehavior: ({ routeId }) => (routeId === '/' ? [] : undefined) },
    }),
    react(),
    dropBundledOnnxWasm(),
    toolPages(),
    stampServiceWorker(),
  ],
  resolve: {
    // Workspace packages are used from their TypeScript source, not their build.
    conditions: ['source', 'module', 'browser', 'development|production'],
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    headers: siteHeaders('dev'),
  },
  // upgrade-insecure-requests is left out locally: the test servers are plain http on 127.0.0.1.
  preview: {
    headers: siteHeaders('preview'),
  },
});
