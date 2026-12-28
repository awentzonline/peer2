import { once } from 'node:events';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { startServer } from './server.ts';

let server: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  server = await startServer({ port: 0, host: '127.0.0.1' });
});
afterAll(() => server.close());

/** Opens a socket that buffers messages, so none are missed between awaits. */
function connect(path: string) {
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}${path}`);
  // biome-ignore lint/suspicious/noExplicitAny: tests inspect arbitrary messages
  const messages: any[] = [];
  socket.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
  return {
    socket,
    messages,
    // biome-ignore lint/suspicious/noExplicitAny: tests inspect arbitrary messages
    waitFor: (match: (message: any) => boolean) =>
      expect.poll(() => messages.find(match), { interval: 5 }).toBeDefined(),
  };
}

test('play: players in a room see each other move; other rooms are separate', async () => {
  const a = connect('/ws/play?room=one');
  const b = connect('/ws/play?room=one');
  const other = connect('/ws/play?room=two');
  await Promise.all([a, b, other].map((client) => client.waitFor((m) => m.t === 'welcome')));
  const { playerId } = a.messages[0];

  a.socket.send(JSON.stringify({ t: 'input', input: { x: 0, z: 1 } }));
  await b.waitFor((m) => m.world?.players[playerId]?.z > 0);
  await other.waitFor((m) => m.t === 'snapshot');
  const snapshots = other.messages.filter((m) => m.t === 'snapshot');
  expect(snapshots.every((m) => Object.keys(m.world.players).length === 1)).toBe(true);

  a.socket.close();
  await b.waitFor((m) => m.t === 'snapshot' && !(playerId in m.world.players) && m.world.tick > 1);
});

test('signal: first peer hosts, messages are relayed, room ends with the host', async () => {
  const host = connect('/ws/signal?room=one');
  await host.waitFor((m) => m.t === 'joined');
  const hostId = host.messages[0].id;
  expect(host.messages[0].hostId).toBe(hostId);

  const guest = connect('/ws/signal?room=one');
  await guest.waitFor((m) => m.t === 'joined' && m.hostId === hostId);
  const guestId = guest.messages[0].id;

  guest.socket.send(JSON.stringify({ t: 'signal', to: hostId, data: 'offer' }));
  await host.waitFor((m) => m.t === 'signal' && m.from === guestId && m.data === 'offer');

  host.socket.close();
  await once(guest.socket, 'close');
});

test('bad requests are closed and do not bring the server down', async () => {
  const invalid = ['/ws/play', '/ws/play?room=a%20b', '/ws/nope?room=a'].map(connect);
  const codes = await Promise.all(invalid.map(({ socket }) => once(socket, 'close')));
  expect(codes.map(([code]) => code)).toEqual([1008, 1008, 1008]);

  const oversized = connect('/ws/play?room=big');
  await once(oversized.socket, 'open');
  oversized.socket.send('x'.repeat(100_000));
  await once(oversized.socket, 'close');

  expect((await fetch(`http://127.0.0.1:${server.port}/health`)).status).toBe(200);
});
