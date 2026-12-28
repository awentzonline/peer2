import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { HostedGame } from '@peer/net';
import { CloseCode } from '@peer/rooms/signaling';
import { type WebSocket, WebSocketServer } from 'ws';
import { GameRooms } from './rooms.ts';
import { joinSignaling } from './signaling.ts';

/** Finds dead connections, and keeps proxies from closing quiet ones. */
const PING_MS = 20_000;
const ROOM_PATTERN = /^[\w-]{1,64}$/;

/** Starts a server for one game. Routes: /health, /ws/play?room=x and /ws/signal?room=x. */
export async function startServer<I, E, C, H>(
  hosted: HostedGame<I, E, C, H>,
  options: { port: number; host: string },
) {
  const rooms = new GameRooms(hosted);
  const http = createServer((request, response) => {
    response.writeHead(request.url === '/health' ? 200 : 404).end();
  });
  const sockets = new WebSocketServer({ server: http, maxPayload: 64 * 1024 });

  const alive = new WeakSet<WebSocket>();
  const pinger = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!alive.delete(socket)) socket.terminate();
      else socket.ping();
    }
  }, PING_MS);

  sockets.on('connection', (socket, request) => {
    // Without a listener, a protocol error from one client would crash the process.
    socket.on('error', (error) => console.warn('socket error:', error.message));

    alive.add(socket);
    socket.on('pong', () => alive.add(socket));

    const url = URL.parse(request.url ?? '/', 'http://localhost');
    const room = url?.searchParams.get('room') ?? '';
    if (!ROOM_PATTERN.test(room)) return socket.close(CloseCode.invalidRequest, 'invalid room');

    if (url?.pathname === '/ws/play') rooms.join(room, socket);
    else if (url?.pathname === '/ws/signal') joinSignaling(room, socket);
    else socket.close(CloseCode.invalidRequest, 'unknown path');
  });

  http.listen(options.port, options.host);
  await once(http, 'listening');

  return {
    port: (http.address() as AddressInfo).port,
    async close() {
      clearInterval(pinger);
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
      http.close();
      await once(http, 'close');
    },
  };
}
