import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { joinGame } from './game.ts';
import { joinSignaling } from './signaling.ts';

const ROOM_PATTERN = /^[\w-]{1,64}$/;

/** Starts the game server. Routes: /health, /ws/play?room=x and /ws/signal?room=x. */
export async function startServer(options: { port: number; host: string }) {
  const http = createServer((request, response) => {
    response.writeHead(request.url === '/health' ? 200 : 404).end();
  });
  const sockets = new WebSocketServer({ server: http, maxPayload: 64 * 1024 });

  sockets.on('connection', (socket, request) => {
    // Without a listener, a protocol error from one client would crash the process.
    socket.on('error', (error) => console.warn('socket error:', error.message));

    const url = URL.parse(request.url ?? '/', 'http://localhost');
    const room = url?.searchParams.get('room') ?? '';
    if (!ROOM_PATTERN.test(room)) return socket.close(1008, 'invalid room');

    const id = randomUUID();
    if (url?.pathname === '/ws/play') joinGame(room, id, socket);
    else if (url?.pathname === '/ws/signal') joinSignaling(room, id, socket);
    else socket.close(1008, 'unknown path');
  });

  http.listen(options.port, options.host);
  await once(http, 'listening');

  return {
    port: (http.address() as AddressInfo).port,
    async close() {
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
      http.close();
      await once(http, 'close');
    },
  };
}
