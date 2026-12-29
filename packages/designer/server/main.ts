import { resolve } from 'node:path';
import { createServer } from 'vite';
import { createApi } from './api.ts';

// Usage: main.ts [folder with the games]
const root = resolve(import.meta.dirname, '../../..');
const api = createApi({
  games: resolve(process.argv[2] ?? `${root}/games`),
  tools: `${root}/tools/blender`,
});
process.on('exit', () => api.close());
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit());

const server = await createServer({
  configFile: false,
  root: resolve(import.meta.dirname, '../client'),
  // It writes files, so it is for this computer only.
  server: { host: 'localhost', port: Number(process.env.PORT ?? 5180) },
  plugins: [
    {
      name: 'designer-api',
      configureServer({ middlewares }) {
        middlewares.use((request, response, next) => {
          if (request.url?.startsWith('/api/')) void api.handle(request, response);
          else next();
        });
      },
    },
  ],
});
await server.listen();
server.printUrls();
