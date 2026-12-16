import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { vendorPaths } from './scripts/vendor-paths.mjs';

export default defineConfig({
  define: { __VENDOR__: JSON.stringify(vendorPaths()) },
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**'],
  },
  resolve: {
    // Workspace packages are used from their TypeScript source, not their build.
    conditions: ['source', 'module', 'browser', 'development|production'],
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
