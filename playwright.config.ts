import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4191', ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
  webServer: {
    command: 'npx vite build && npx vite preview --port 4191 --strictPort --bypass-lock',
    url: 'http://localhost:4191',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
