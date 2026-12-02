import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { TanStackRouterVite } from '@tanstack/router-plugin/vite';
import type { Plugin } from 'vite';
import { vendorPaths } from './scripts/vendor-paths.mjs';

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

// https://vitejs.dev/config/
export default defineConfig({
  define: { __VENDOR__: JSON.stringify(vendorPaths()) },
  worker: { format: 'es', plugins: () => [dropBundledOnnxWasm()] },
  optimizeDeps: {
    include: ['@huggingface/transformers'],
    // Pre-bundling breaks ffmpeg.wasm's worker URL, so load() never resolves in dev.
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
  },
  plugins: [
    TanStackRouterVite({
      routesDirectory: './src/routes',
      generatedRouteTree: './src/routeTree.gen.ts',
    }),
    react(),
    dropBundledOnnxWasm(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
  },
});
