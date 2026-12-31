import path from 'node:path';
import { defineConfig } from 'vitest/config';

const web = path.resolve(__dirname, 'apps/web/src');
export default defineConfig({
  test: {
    maxWorkers: 4,
    projects: [
      { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], environment: 'node' } },
      { test: { name: 'integration', include: ['tests/integration/**/*.test.ts'], environment: 'node', globalSetup: ['tests/integration/global-setup.ts'], testTimeout: 30_000, hookTimeout: 60_000 } },
      { esbuild: { jsx: 'automatic' }, resolve: { alias: { '@': web } }, test: { name: 'web', include: ['tests/web/**/*.test.tsx'], environment: 'jsdom', setupFiles: ['tests/web/setup.ts'] } },
    ],
  },
});
