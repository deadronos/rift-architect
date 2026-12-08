import { defineConfig } from '@playwright/test';

const origin = 'http://127.0.0.1:4179';
const baseURL = `${origin}/rift-architect/`;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',

  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  use: {
    baseURL,
    browserName: 'chromium',
    viewport: { width: 1440, height: 900 },
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --base /rift-architect/ --host 127.0.0.1 --port 4179 --strictPort',
    url: baseURL,
  },
});
