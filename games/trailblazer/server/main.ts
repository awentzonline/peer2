import { startServer } from '@peer/server';
import { trailblazer } from '../rules/index.ts';

const { port } = await startServer(trailblazer, {
  port: Number(process.env.SERVER_PORT ?? 8787),
  host: process.env.HOST ?? '127.0.0.1',
});
console.log(`server listening on port ${port}`);
