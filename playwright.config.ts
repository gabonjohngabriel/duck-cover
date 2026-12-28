import { defineConfig } from '@playwright/test';

// Ensure local preview server probes bypass any inherited shell HTTP proxy.
const existingNoProxy = process.env.NO_PROXY ?? process.env.no_proxy ?? '';
const noProxyHosts = new Set(
  existingNoProxy
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean),
);
noProxyHosts.add('localhost');
noProxyHosts.add('127.0.0.1');
const mergedNoProxy = Array.from(noProxyHosts).join(',');
process.env.NO_PROXY = mergedNoProxy;
process.env.no_proxy = mergedNoProxy;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 120_000,
  expect: {
    timeout: 20_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    browserName: 'chromium',
    headless: true,
    launchOptions: {
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    },
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
