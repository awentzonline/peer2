import { defineConfig } from 'vite';

const serverPort = process.env.SERVER_PORT ?? '8787';

export default defineConfig({
  server: {
    port: Number(process.env.PORT ?? 5173),
    // Same origin in development; set VITE_SERVER_URL when the server lives elsewhere.
    proxy: { '/ws': { target: `ws://127.0.0.1:${serverPort}`, ws: true } },
  },
});
