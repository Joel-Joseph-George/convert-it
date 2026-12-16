import { defineConfig, devices } from '@playwright/test';

/** The service worker only runs in production builds, so PWA tests use `vite preview`. */
// Another checkout's preview may already hold 4173 locally; E2E_PREVIEW_PORT picks another.
const PREVIEW_PORT = process.env.E2E_PREVIEW_PORT ?? '4173';
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

export default defineConfig({
  testDir: './e2e',
  // Tests share no state, so a file's tests can spread across workers and CI shards.
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // GitHub's runners have 4 cores; Playwright would use only half of them in CI.
  workers: process.env.CI ? 4 : undefined,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /pwa\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // The P2 and P3 PDF tools, the P3 image, media, data and utility tools and Word to PowerPoint on a phone: touch input, a narrow screen and less memory.
      name: 'mobile',
      testMatch: /(pdf-p[23]-tools|image-p3-tools|p3-media-data-utils|open-with|gap-sweep|word-to-powerpoint)\.spec\.ts/,
      use: { ...devices['Pixel 7'] },
    },
    {
      name: 'pwa',
      testMatch: /pwa\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: PREVIEW_URL, serviceWorkers: 'allow' },
    },
  ],
  webServer: [
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5173',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 30000,
    },
    {
      // CI builds in an earlier step (E2E_SKIP_BUILD=1); locally this builds first.
      command: `${process.env.E2E_SKIP_BUILD ? '' : 'npm run build && '}npx vite preview --host 127.0.0.1 --port ${PREVIEW_PORT} --strictPort`,
      url: PREVIEW_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 240000,
    },
  ],
});
