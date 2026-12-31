import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { HostedGame } from '@peer/net';
import { CloseCode } from '@peer/rooms/signaling';
import { type WebSocket, WebSocketServer } from 'ws';
import { serveFiles } from './files.ts';
import { GameRooms } from './rooms.ts';
import { joinSignaling } from './signaling.ts';

/** Finds dead connections, and keeps proxies from closing quiet ones. */
const PING_MS = 20_000;
const ROOM_PATTERN = /^[\w-]{1,64}$/;

/** Starts a server for one game. Routes: /health, /ws/play?room=x and /ws/signal?room=x. */
export const startServer = <I, E, C, H>(
  hosted: HostedGame<I, E, C, H>,
  options: { port: number; host: string },
) => startArcade({ '': new GameRooms(hosted) }, options);

/**
 * Starts a server for several games. Each has routes below its own path, such as /derby/ws/play, and rooms of its
 * own: two games can both have a room called lobby. `files` is a folder with everything else, such as their pages.
 */
export async function startArcade(
  games: Readonly<Record<string, Pick<GameRooms<never, never, never, never>, 'join'>>>,
  options: { port: number; host: string; files?: string },
) {
  const http = createServer((request, response) => {
    if (request.url === '/health') response.writeHead(200).end();
    else if (options.files) serveFiles(options.files, request, response);
    else response.writeHead(404).end();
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

    const [, path = '', kind] = /^(.*)\/ws\/(play|signal)$/.exec(url?.pathname ?? '') ?? [];
    const rooms = Object.hasOwn(games, path) ? games[path] : undefined;
    if (rooms && kind === 'play') rooms.join(room, socket);
    else if (rooms && kind === 'signal') joinSignaling(`${path}/${room}`, socket);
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
