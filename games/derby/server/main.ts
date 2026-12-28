import { startServer } from '@peer/server';
import { derby } from '../rules/index.ts';

const { port } = await startServer(derby, {
  port: Number(process.env.SERVER_PORT ?? 8787),
  host: process.env.HOST ?? '127.0.0.1',
});
console.log(`server listening on port ${port}`);
