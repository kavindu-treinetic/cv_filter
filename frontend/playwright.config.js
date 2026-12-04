// End-to-end tests: real browser -> Vite dev server -> FastAPI backend -> MongoDB + gemma4:26b.
//   1. backend running on :8000 and seeded (python -m app.scripts.seed)
//   2. npx playwright test            (starts `npm run dev` if :5173 is not already up)
// Uses the locally installed Google Chrome (no Playwright browser download). Override with PW_CHANNEL=chromium.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 6 * 60_000, // AI steps go through the shared model server
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1, // the LLM server handles one request at a time
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  globalSetup: './tests/e2e/global-setup.js',
  use: {
    baseURL: process.env.BASE_URL || 'http://localhost:5173',
    channel: process.env.PW_CHANNEL || 'chrome',
    headless: process.env.HEADED ? false : true,
    // SLOWMO=500 pauses that many ms between actions, so a headed run can be followed by eye
    launchOptions: { slowMo: Number(process.env.SLOWMO || 0) },
    viewport: { width: 1440, height: 900 },
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
