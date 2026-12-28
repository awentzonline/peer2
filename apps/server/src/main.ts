import { startServer } from './server.ts';

const { port } = await startServer({
  port: Number(process.env.SERVER_PORT ?? 8787),
  host: process.env.HOST ?? '127.0.0.1',
});
console.log(`server listening on port ${port}`);
