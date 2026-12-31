import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { type HostedGame, NetClient, NetHost, type Transport } from '@peer/net';
import { type Body, game, type Input } from '@peer/net/test-world';
import { CloseCode } from '@peer/rooms/signaling';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createIceServers } from './ice.ts';
import { GameRooms } from './rooms.ts';
import { startArcade, startServer } from './server.ts';

/** The server knows nothing about any real game, and neither do its tests. */
const hosted: HostedGame<Input, Body, string, string> = {
  game,
  createHost(options) {
    const host: NetHost<Input, Body, string, string> = new NetHost(game, {
      ...options,
      onMessage: (from, text) => host.broadcast(`${from}: ${text}`),
    });
    return host;
  },
};

let server: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  server = await startServer(hosted, { port: 0, host: '127.0.0.1' });
});
afterAll(() => server.close());

const open = (path: string) => new WebSocket(`ws://127.0.0.1:${server.port}${path}`);

/** A real client over a real socket. */
function play(room: string) {
  let socket: WebSocket;
  const chat: string[] = [];
  const states: string[] = [];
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
      onStatus: ({ state }) => states.push(state),
      onMessage: (message) => chat.push(message),
    },
  );
  const timer = setInterval(() => client.update(), 5);
  return {
    client,
    chat,
    states,
    breakConnection: () => socket.terminate(),
    stop() {
      client.close();
      clearInterval(timer);
    },
  };
}

const players = ({ client }: ReturnType<typeof play>) => client.view();

const eventually = <T>(read: () => T) => expect.poll(read, { interval: 5, timeout: 4000 });

test('play: players in a room see each other and chat; other rooms are separate', async () => {
  const [a, b, other] = [play('one'), play('one'), play('two')];
  await eventually(() => players(a).size).toBe(2);
  await eventually(() => players(b).size).toBe(2);
  await eventually(() => players(other).size).toBe(1);

  a.client.input = { x: 1 };
  await eventually(() => players(b).get(a.client.playerId)?.x).toBeGreaterThan(0.5);
  b.client.send('hello');
  b.client.send('bye');
  await eventually(() => a.chat).toEqual([2, 2].map((id, i) => `${id}: ${['hello', 'bye'][i]}`));
  expect(other.chat).toEqual([]);

  a.stop();
  await eventually(() => players(b).size).toBe(1);
  for (const player of [b, other]) player.stop();
});

test('play: a broken connection resumes as the same player', async () => {
  const [a, b] = [play('resume'), play('resume')];
  await eventually(() => players(b).size).toBe(2);
  const id = a.client.playerId;
  a.breakConnection();
  // Recorded, because reconnecting may take less time than there is between two looks.
  await eventually(() => a.states.slice(-2)).toEqual(['reconnecting', 'connected']);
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
      // Not expect.poll, which does not work in concurrent tests.
      return vi.waitFor(() => find() ?? Promise.reject(new Error(JSON.stringify(match))), {
        interval: 5,
        timeout: 4000,
      });
    },
  };
}
const hostKey = 'host-key-0123456789';
const guestKey = 'guest-key-0123456789';

// The slow ones only wait, so they run side by side.
describe.concurrent('signal', { timeout: 10_000 }, () => {
  test('relays between the first peer and its guests', async () => {
    const host = signal('relay', 'any', hostKey);
    await host.receive({ t: 'joined', hosting: true });
    const guest = signal('relay', 'any', guestKey);
    const { id } = await guest.receive({ t: 'joined', hosting: false });

    guest.socket.send(JSON.stringify({ t: 'signal', to: '', data: 'offer' }));
    await host.receive({ t: 'signal', from: id, data: 'offer' });
    host.socket.send(JSON.stringify({ t: 'signal', to: id, data: 'answer' }));
    await guest.receive({ t: 'signal', data: 'answer' });
    for (const { socket } of [host, guest]) socket.close(CloseCode.left);
  });

  test('when the host leaves, only somebody who was there can take over', async () => {
    const host = signal('leave', 'any', hostKey);
    await host.receive({ t: 'joined', hosting: true });
    const guest = signal('leave', 'any', guestKey);
    await guest.receive({ t: 'joined', hosting: false });
    host.socket.close(CloseCode.left);
    expect(await guest.closed).toBe(CloseCode.hostLeft);

    // A newcomer would start an empty game, and one that lies about it is not a member.
    const strangerKey = 'stranger-key-0123456789';
    expect(await signal('leave', 'any', strangerKey).closed).toBe(CloseCode.hostUnavailable);
    expect(await signal('leave', 'guest', strangerKey).closed).toBe(CloseCode.hostUnavailable);

    const successor = signal('leave', 'guest', guestKey);
    await successor.receive({ t: 'joined', hosting: true, hostLeft: true });
    const newcomer = signal('leave', 'any', strangerKey);
    await newcomer.receive({ t: 'joined', hosting: false });
    // The old host can come back, but as a guest.
    expect(await signal('leave', 'host', hostKey).closed).toBe(CloseCode.roomTaken);
    for (const { socket } of [newcomer, successor]) socket.close(CloseCode.left);
  });

  test('when the host crashes, a guest can take over after a moment', async () => {
    const host = signal('crash', 'any', hostKey);
    await host.receive({ t: 'joined', hosting: true });
    const guest = signal('crash', 'any', guestKey);
    await guest.receive({ t: 'joined', hosting: false });
    host.socket.terminate();
    await host.closed;
    expect(await signal('crash', 'guest', guestKey).closed).toBe(CloseCode.hostUnavailable);
    await setTimeout(4100);
    const successor = signal('crash', 'guest', guestKey);
    await successor.receive({ t: 'joined', hosting: true, hostLeft: false });
    for (const { socket } of [guest, successor]) socket.close(CloseCode.left);
  });

  test('a host that no longer reacts is found out', async () => {
    const host = signal('dead', 'any', hostKey);
    await host.receive({ t: 'joined', hosting: true });
    const guest = signal('dead', 'any', guestKey);
    await guest.receive({ t: 'joined', hosting: false });
    // One that answers keeps its room.
    host.socket.once('message', () => host.socket.send(JSON.stringify({ t: 'alive' })));
    const check = signal('dead', 'guest', guestKey);
    await host.receive({ t: 'probe' });
    await setTimeout(3100);
    expect(check.socket.readyState).toBe(WebSocket.OPEN);

    const back = signal('dead', 'guest', guestKey);
    await back.receive({ t: 'joined', hosting: false });
    expect(await back.closed).toBe(CloseCode.hostUnavailable);
    for (const { socket } of [guest, check]) socket.close(CloseCode.left);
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

describe('several games', () => {
  let folder: string;
  let arcade: Awaited<ReturnType<typeof startArcade>>;
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'arcade-'));
    await mkdir(join(folder, 'site/one'), { recursive: true });
    await writeFile(join(folder, 'secret.txt'), 'secret');
    await writeFile(join(folder, 'site/index.html'), 'all games');
    await writeFile(join(folder, 'site/one/index.html'), 'game one');
    arcade = await startArcade(
      { '/one': new GameRooms(hosted), '/two': new GameRooms(hosted) },
      { port: 0, host: '127.0.0.1', files: join(folder, 'site') },
    );
  });
  afterAll(async () => {
    await arcade.close();
    await rm(folder, { recursive: true });
  });

  /** Not fetch, which tidies up a path before it asks for it. */
  const get = async (path: string, headers = {}) => {
    const asked = request({ port: arcade.port, host: '127.0.0.1', path, headers }).end();
    const [response] = await once(asked, 'response');
    return {
      code: response.statusCode,
      headers: response.headers,
      body: (await response.toArray()).join(''),
    };
  };

  test('rooms of the same name are separate', async () => {
    const enter = (path: string, key: string) => {
      const socket = new WebSocket(`ws://127.0.0.1:${arcade.port}${path}/ws/signal?room=lobby`);
      socket.on('open', () => socket.send(JSON.stringify({ t: 'join', as: 'any', key })));
      return once(socket, 'message').then(([raw]) => ({
        socket,
        ...JSON.parse(raw.toString()),
      }));
    };
    const first = await enter('/one', hostKey);
    const guest = await enter('/one', guestKey);
    const other = await enter('/two', guestKey);
    expect([first, guest, other].map(({ hosting }) => hosting)).toEqual([true, false, true]);
    for (const { socket } of [guest, first, other]) socket.close(CloseCode.left);

    for (const path of ['/three', '', '/constructor', '/__proto__']) {
      const socket = new WebSocket(`ws://127.0.0.1:${arcade.port}${path}/ws/play?room=lobby`);
      expect((await once(socket, 'close'))[0]).toBe(CloseCode.invalidRequest);
    }
  });

  test('serves the pages', async () => {
    expect(await get('/?room=x')).toMatchObject({ code: 200, body: 'all games' });
    const page = await get('/one/');
    expect(page).toMatchObject({ code: 200, body: 'game one' });
    expect(page.headers['content-type']).toContain('text/html');
    expect((await get('/one/', { 'if-none-match': page.headers.etag })).code).toBe(304);
    expect((await get('/one?room=x')).headers.location).toBe('/one/?room=x');
    expect((await get('//one')).headers.location).toBe('/one/');
  });

  test('serves nothing from outside the folder', async () => {
    const paths = ['/../secret.txt', '/%2e%2e/secret.txt', '/one/..%2f..%2fsecret.txt', '/%00'];
    for (const path of [...paths, '/nothing', '/index.html/']) {
      expect(await get(path), path).toMatchObject({ code: 404, body: '' });
    }
    expect((await get('/%')).code).toBe(400);
  });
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
