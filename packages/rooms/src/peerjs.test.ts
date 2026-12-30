import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { type WebSocket as Socket, WebSocketServer } from 'ws';
import type { Signaling } from './introduction.ts';
import { introduceOverPeerJs } from './peerjs.ts';
import { RoomTakenError } from './websocket.ts';

/**
 * Behaves like the public server of PeerJS did in December 2026, which is stricter than the one that
 * they publish: it hangs up on whoever sends something that their library would not.
 */
const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
const holders = new Map<string, { token: string; socket: Socket }>();
server.on('connection', (socket, request) => {
  const query = new URL(request.url ?? '', 'http://localhost').searchParams;
  const [id, token] = [query.get('id') ?? '', query.get('token') ?? ''];
  const tell = (to: Socket, message: object) => to.send(JSON.stringify(message));
  const previous = holders.get(id);
  if (previous) {
    const loser = previous.token === token ? previous.socket : socket;
    tell(loser, { type: 'ID-TAKEN' });
    loser.close();
    if (loser === socket) return;
  }
  holders.set(id, { token, socket });
  socket.on('close', () => {
    if (holders.get(id)?.socket === socket) holders.delete(id);
  });
  socket.on('message', (raw) => {
    const { type, dst, payload } = JSON.parse(raw.toString());
    if (type === 'HEARTBEAT') return;
    const description = { OFFER: 'offer', ANSWER: 'answer' }[type as string];
    const valid =
      payload?.type === 'data' &&
      payload.connectionId &&
      (description ? payload.sdp?.type === description : type === 'CANDIDATE' && payload.candidate);
    if (!valid) return socket.close();
    const to = holders.get(dst);
    if (to) tell(to.socket, { type, src: id, dst, payload });
    else tell(socket, { type: 'EXPIRE', src: dst, dst: id });
  });
  tell(socket, { type: 'OPEN' });
});

let url: string;
beforeAll(async () => {
  if (!server.address()) await once(server, 'listening');
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/peerjs?key=peerjs`;
});
afterAll(() => {
  for (const socket of server.clients) socket.terminate();
  server.close();
});

const player = (room: string) => introduceOverPeerJs({ url, game: 'test' }, room);
const offer = { description: { type: 'offer', sdp: 'x' } } as const;
const answer = { description: { type: 'answer', sdp: 'y' } } as const;
const candidate = { candidate: { candidate: 'z' } };
const close = (...all: Signaling[]) => {
  for (const signaling of all) signaling.close(true);
};
const released = (room: string) =>
  vi.waitFor(() => expect(holders.has(`test-${room}`)).toBe(false));

test('the first player hosts, and signals travel both ways', async () => {
  const host = await player('relay')('any', 'host-key', false);
  const guest = await player('relay')('any', 'guest-key', false);
  const elsewhere = await player('other')('any', 'other-key', false);
  expect([host, guest, elsewhere].map(({ hosting }) => hosting)).toEqual([true, false, true]);

  host.onSignal = vi.fn((from) => {
    host.send(from, answer);
    host.send(from, candidate);
  });
  guest.onSignal = vi.fn();
  guest.send('', offer);
  await vi.waitFor(() => expect(guest.onSignal).toHaveBeenCalledTimes(2));
  expect(host.onSignal).toHaveBeenCalledExactlyOnceWith(expect.any(String), offer);
  expect(guest.onSignal).toHaveBeenNthCalledWith(1, 'test-relay', answer);
  expect(guest.onSignal).toHaveBeenNthCalledWith(2, 'test-relay', candidate);
  close(host, guest, elsewhere);
});

test('when the host said farewell, one of the guests takes over at once', async () => {
  const host = await player('leave')('any', 'host-key', false);
  const guests = [player('leave'), player('leave')];
  close(...(await Promise.all(guests.map((join, i) => join('any', `key-${i}`, false)))));
  close(host);
  await released('leave');

  const next = await Promise.all(guests.map((join, i) => join('guest', `key-${i}`, true)));
  expect(next.map(({ hosting }) => hosting).sort()).toEqual([false, true]);
  expect(next.find(({ hosting }) => hosting)?.hostLeft).toBe(true);
  await expect(player('leave')('host', 'host-key', false)).rejects.toThrow(RoomTakenError);
  close(...next);
});

test('a guest gives a missing host some time to come back', async () => {
  const clock = vi.spyOn(performance, 'now');
  const later = (ms: number) => clock.mockReturnValue(performance.now() + ms);
  const join = player('missing');
  const look = async () => {
    const guest = await join('guest', 'guest-key', false);
    if (guest.hosting) return guest;
    const missing = new Promise((resolve) => {
      guest.onClose = resolve;
    });
    guest.send('', offer);
    expect(await missing).toBeInstanceOf(Error);
    guest.close(false);
    return guest;
  };
  expect((await look()).hosting).toBe(false);
  later(3000);
  expect((await look()).hosting).toBe(false);
  later(1500);
  const successor = await look();
  expect(successor).toMatchObject({ hosting: true, hostLeft: false });
  clock.mockRestore();
  close(successor);
});

test('a host gets its room back, even before the server noticed that it was gone', async () => {
  const host = player('reclaim');
  const first = await host('any', 'host-key', false);
  first.onClose = vi.fn();
  const second = await host('host', 'host-key', false);
  expect(second.hosting).toBe(true);
  await vi.waitFor(() => expect(first.onClose).toHaveBeenCalled());
  const guest = await player('reclaim')('any', 'guest-key', false);
  expect(guest.hosting).toBe(false);
  close(guest, second);
});

test('a room with an odd name is refused for good', async () => {
  await expect(player('a b')('any', 'key', false)).rejects.toThrow('Invalid room');
});
