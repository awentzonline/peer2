import { fileURLToPath } from 'node:url';
import { startArcade } from '@peer/server';
import { games } from './games.ts';

const { port } = await startArcade(games, {
  port: Number(process.env.PORT ?? 5170),
  host: process.env.HOST ?? '127.0.0.1',
  files: fileURLToPath(new URL('./dist', import.meta.url)),
});
console.log(`All games: http://localhost:${port}`);
