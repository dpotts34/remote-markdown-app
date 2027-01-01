import { defineConfig, devices } from '@playwright/test';

// Set TEST_PORT to run tests from several checkouts at the same time.
const port = Number(process.env.TEST_PORT ?? 4187);
const baseURL = `http://127.0.0.1:${port}/remote-markdown-app/`;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  reporter: 'list',
  use: {
    ...devices['iPhone 13'],
    browserName: 'webkit',
    baseURL,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
