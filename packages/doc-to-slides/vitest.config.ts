import { defineConfig } from 'vitest/config';

// Node only, no browser globals: the package must work without them.
export default defineConfig({ test: { environment: 'node', include: ['test/**/*.test.ts'] } });
