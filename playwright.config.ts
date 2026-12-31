import { defineConfig } from '@playwright/test';

const extra = (process.env.E2E_BROWSERS ?? '').split(',').map((b) => b.trim()).filter((b): b is 'firefox' | 'webkit' => b === 'firefox' || b === 'webkit');

/** Start the app first (npm run dev), or point E2E_BASE_URL at a running copy with demo data. These tests change data, so never use a live system. */
export default defineConfig({
  testDir: 'tests/e2e', fullyParallel: true, workers: 4, timeout: 90_000, retries: 0, expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000', viewport: { width: 1366, height: 768 }, locale: 'en-IN', timezoneId: 'Asia/Kolkata', actionTimeout: 10_000, screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(process.env.CHROMIUM_PATH ? ['--proxy-bypass-list=<-loopback>;localhost'] : [])] },
  },
  projects: [
    { name: 'setup', testMatch: /setup\.ts/ }, { name: 'app', testMatch: /\.spec\.ts/, dependencies: ['setup'] },
    // Other engines, on request: E2E_BROWSERS=firefox,webkit. They run the page layout, accessibility and main task tests.
    ...extra.map((b) => ({ name: b, testMatch: /(pages|flows)\.spec\.ts/, dependencies: ['setup'], use: { browserName: b, launchOptions: {} } })),
  ],
});
