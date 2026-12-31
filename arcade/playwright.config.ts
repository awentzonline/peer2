import { defineConfig } from '@playwright/test';

// The same port as the suites of the games, so that only one of them can run at a time.
const PORT = 5273;

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  expect: { timeout: 15_000 }, // a busy computer takes a while to load a game
  use: {
    viewport: { width: 640, height: 480 },
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome',
    // Chrome hides local IPs behind mDNS names, which do not resolve in automated browsers.
    launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm start',
    cwd: '..',
    url: `http://127.0.0.1:${PORT}/health`,
    env: { PORT: String(PORT) },
  },
});
