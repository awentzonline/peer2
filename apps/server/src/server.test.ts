import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { NetClient, type Transport } from '@peer/net';
import { CloseCode, game } from '@peer/shared';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { createIceServers } from './ice.ts';
import { startServer } from './server.ts';

let server: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  server = await startServer({ port: 0, host: '127.0.0.1' });
});
afterAll(() => server.close());

const open = (path: string) => new WebSocket(`ws://127.0.0.1:${server.port}${path}`);

/** A real client over a real socket. */
function play(room: string) {
  let socket: WebSocket;
  const chat: string[] = [];
  const client = new NetClient(
    game,
    async () => {
      socket = open(`/ws/play?room=${room}`);
      await once(socket, 'open');
      const transport: Transport = {
        ordered: true,
        bufferedBytes: 0,
        send: (packet) => socket.send(packet),
        close: (leaving) => socket.close(leaving ? CloseCode.left : CloseCode.reconnecting),
        onPacket: null,
        onClose: null,
      };
      socket.on('message', (data) => transport.onPacket?.(data as Buffer));
      socket.on('close', () => transport.onClose?.(false));
      return transport;
    },
    {
      now: () => performance.now(),
      random: Math.random,
      onMessage: ({ from, text }) => chat.push(`${from}: ${text}`),
    },
  );
  const timer = setInterval(() => client.update(), 5);
  return {
    client,
    chat,
    breakConnection: () => socket.terminate(),
    stop() {
      client.close();
      clearInterval(timer);
    },
  };
}

const eventually = <T>(read: () => T) => expect.poll(read, { interval: 5, timeout: 4000 });

test('play: players in a room see each other and chat; other rooms are separate', async () => {
  const [a, b, other] = [play('one'), play('one'), play('two')];
  await eventually(() => a.client.view().size).toBe(2);
  await eventually(() => b.client.view().size).toBe(2);
  await eventually(() => other.client.view().size).toBe(1);

  a.client.input = { x: 0, z: 1 };
  await eventually(() => b.client.view().get(a.client.playerId)?.z).toBeGreaterThan(0.5);
  b.client.send('hello');
  b.client.send('   ');
  b.client.send('bye');
  await eventually(() => a.chat).toEqual([2, 2].map((id, i) => `${id}: ${['hello', 'bye'][i]}`));
  expect(other.chat).toEqual([]);

  a.stop();
  await eventually(() => b.client.view().size).toBe(1);
  for (const player of [b, other]) player.stop();
});

test('play: a broken connection resumes as the same player', async () => {
  const [a, b] = [play('resume'), play('resume')];
  await eventually(() => b.client.view().size).toBe(2);
  const id = a.client.playerId;
  a.breakConnection();
  await eventually(() => a.client.status.state).toBe('reconnecting');
  await eventually(() => a.client.status.state).toBe('connected');
  expect(a.client.playerId).toBe(id);
  expect(b.client.view().has(id)).toBe(true);
  for (const player of [a, b]) player.stop();
});

/** Opens a signaling socket that buffers messages, so none are missed between awaits. */
function signal(room: string, as: 'any' | 'host' | 'guest', key: string) {
  const socket = open(`/ws/signal?room=${room}`);
  // biome-ignore lint/suspicious/noExplicitAny: tests inspect arbitrary messages
  const messages: any[] = [];
  socket.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
  socket.on('open', () => socket.send(JSON.stringify({ t: 'join', as, key })));
  return {
    socket,
    closed: once(socket, 'close').then(([code]) => code as number),
    // biome-ignore lint/suspicious/noExplicitAny: tests inspect arbitrary messages
    async receive(match: object): Promise<any> {
      const find = () => messages.find((m) => Object.entries(match).every(([k, v]) => m[k] === v));
      await eventually(find).toBeDefined();
      return find();
    },
  };
}
const hostKey = 'host-key-0123456789';
const guestKey = 'guest-key-0123456789';

describe('signal', () => {
  test('relays between the first peer and its guests until the host leaves', async () => {
    const host = signal('relay', 'any', hostKey);
    await host.receive({ t: 'joined', hosting: true });
    const guest = signal('relay', 'any', guestKey);
    const { id } = await guest.receive({ t: 'joined', hosting: false });

    guest.socket.send(JSON.stringify({ t: 'signal', to: '', data: 'offer' }));
    await host.receive({ t: 'signal', from: id, data: 'offer' });
    host.socket.send(JSON.stringify({ t: 'signal', to: id, data: 'answer' }));
    await guest.receive({ t: 'signal', data: 'answer' });

    host.socket.close(CloseCode.left);
    expect(await guest.closed).toBe(CloseCode.hostLeft);
    // A guest that returns must not end up hosting an empty room.
    expect(await signal('relay', 'guest', guestKey).closed).toBe(CloseCode.hostLeft);
  });

  test('a host that lost its connection gets its room back; nobody else can', async () => {
    const host = signal('reclaim', 'any', hostKey);
    await host.receive({ t: 'joined', hosting: true });
    const guest = signal('reclaim', 'any', guestKey);
    await guest.receive({ t: 'joined' });
    host.socket.terminate();
    await host.closed;

    const early = signal('reclaim', 'any', 'another-key-0123456789');
    expect(await early.closed).toBe(CloseCode.hostUnavailable);
    expect(await signal('reclaim', 'host', guestKey).closed).toBe(CloseCode.roomTaken);

    const back = signal('reclaim', 'host', hostKey);
    await back.receive({ t: 'joined', hosting: true });
    expect(guest.socket.readyState).toBe(WebSocket.OPEN);
    guest.socket.close(CloseCode.left);
    await back.receive({ t: 'peer-left', left: true });
    back.socket.close(CloseCode.left);
  });
});

test('bad requests are closed and do not bring the server down', async () => {
  const codes = ['/ws/play', '/ws/play?room=a%20b', '/ws/nope?room=a'].map(async (path) => {
    const [code] = await once(open(path), 'close');
    return code;
  });
  expect(await Promise.all(codes)).toEqual([1008, 1008, 1008]);

  for (const path of ['/ws/play?room=bad', '/ws/signal?room=bad']) {
    for (const data of ['x'.repeat(100_000), 'nonsense', '{}']) {
      const socket = open(path);
      await once(socket, 'open');
      socket.send(data);
      await once(socket, 'close');
    }
  }
  expect((await fetch(`http://127.0.0.1:${server.port}/health`)).status).toBe(200);
});

test('TURN credentials expire and never contain the secret', () => {
  const env = { STUN_URL: 'stun:s', TURN_URL: 'turn:t', TURN_SECRET: 'secret' };
  const username = String(1000 + 12 * 60 * 60);
  const credential = createHmac('sha1', 'secret').update(username).digest('base64');
  expect(createIceServers(env, 1_000_000)).toEqual([
    { urls: 'stun:s' },
    { urls: 'turn:t', username, credential },
  ]);
  expect(createIceServers({})).toEqual([]);
});
