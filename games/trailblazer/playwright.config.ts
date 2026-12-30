import { defineConfig } from '@playwright/test';

// Separate ports from `npm run dev`, so tests never attach to a running dev server.
// All games share them, so that only one suite can run at a time: together they are too slow to pass.
const CLIENT_PORT = 5273;
const SERVER_PORT = 8887;

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: Boolean(process.env.CI),
  workers: 1, // each test loads the game twice, and four at once take too long
  expect: { timeout: 10_000 }, // a busy computer takes a while to load the game
  use: {
    // WebGL is rendered in software here: a small canvas keeps the CPU free for the test itself.
    viewport: { width: 320, height: 240 },
    baseURL: `http://localhost:${CLIENT_PORT}`,
    channel: 'chrome', // the installed Chrome; no Playwright browser download needed
    // Chrome hides local IPs behind mDNS names, which do not resolve in automated browsers.
    launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npm run start',
      url: `http://127.0.0.1:${SERVER_PORT}/health`,
      env: { SERVER_PORT: String(SERVER_PORT) },
    },
    {
      command: `npm run dev:client -- --port ${CLIENT_PORT} --strictPort`,
      url: `http://localhost:${CLIENT_PORT}`,
      env: { SERVER_PORT: String(SERVER_PORT) },
    },
  ],
});
