import { expect, test } from 'vitest';
import { NetHost } from './host.ts';
import type { Handover } from './protocol.ts';
import { sha256 } from './sha256.ts';
import { type Body, game, type Input, World } from './test-world.ts';
import { createLoopback, type NetworkConditions, withConditions } from './transport.ts';

test('sha256 matches the published examples', () => {
  const hex = (text: string) =>
    Array.from(sha256(text), (byte) => byte.toString(16).padStart(2, '0')).join('');
  expect(hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  expect(hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  expect(hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  );
});

/** Players who host for each other: whoever connects while there is no host becomes it. */
function createPeers(conditions: Partial<NetworkConditions> = {}) {
  const world = new World();
  const full = { latencyMs: 0, jitterMs: 0, loss: 0, duplicates: 0, ...conditions };
  let tokens = 0;
  let current: { host: NetHost<Input, Body, string, string>; owner: symbol } | undefined;
  let hostLeft = false;
  const handovers: (Handover<Body> | undefined)[] = [];

  const join = () => {
    const owner = Symbol();
    const peer = world.join({
      async connect(handover) {
        if (!current) {
          handovers.push(handover);
          const host = new NetHost(game, {
            now: () => world.now,
            createToken: () => `peer-token-${++tokens}`,
            migratable: true,
            ...(handover && { resume: { handover, hostLeft } }),
          });
          current = { host, owner };
        }
        const local = current.owner === owner;
        const [near, far] = createLoopback(world.schedule, local);
        const { host } = current;
        const send = far.send;
        far.send = (packet, reliable) => {
          if (host === current?.host || hostLeft) send(packet, reliable); // the dead are silent
        };
        host.accept(far, { local });
        if (local) return near;
        return withConditions(near, full, { ...world, now: () => world.now });
      },
    });
    return { ...peer, isHost: () => current?.owner === owner };
  };
  return {
    world,
    join,
    handovers,
    host: () => current?.host,
    /** The host disappears; `left` if on purpose. Its own client goes with it. */
    stopHost(peers: ReturnType<typeof join>[], left: boolean) {
      const old = current?.host;
      const owner = peers.find((peer) => peer.isHost());
      current = undefined;
      hostLeft = left;
      if (left) old?.release();
      owner?.client.close();
      return owner;
    },
    run: (ms: number, eachFrame?: () => void) => {
      return world.run(ms, () => {
        current?.host.update();
        eachFrame?.();
      });
    },
  };
}

const x = (peer: { client: { view(): ReadonlyMap<number, Body> } }, id: number) =>
  peer.client.view().get(id)?.x ?? Number.NaN;

test('the game goes on when the host leaves, again and again', async () => {
  const room = createPeers({ latencyMs: 30, jitterMs: 10, loss: 0.02 });
  let peers = [room.join()];
  await room.run(200);
  peers.push(room.join(), room.join(), room.join());
  await room.run(1000);
  const ids = peers.map(({ client }) => client.playerId);
  expect(new Set(ids).size).toBe(4);

  for (const [i, peer] of peers.entries()) peer.client.input = { x: (i + 1) / 10 };
  await room.run(3000);
  for (const peer of peers) peer.client.input = { x: 0 };
  await room.run(1000);

  while (peers.length > 1) {
    const tick = room.host()?.tick ?? 0;
    const before = new Map(
      peers.map(({ client }) => [client.playerId, x({ client }, client.playerId)]),
    );
    const gone = room.stopHost(peers, true);
    peers = peers.filter((peer) => peer !== gone);

    // Nobody may see the world disappear or a player jump while it changes hands.
    await room.run(1500, () => {
      for (const peer of peers) {
        for (const other of peers) {
          const id = other.client.playerId;
          expect(x(peer, id)).toBe(before.get(id));
        }
      }
    });
    expect(peers.every(({ client }) => client.status.state === 'connected')).toBe(true);
    expect(room.host()?.playerIds.sort()).toEqual(
      peers.map(({ client }) => client.playerId).sort(),
    );
    expect(room.host()?.tick).toBeGreaterThan(tick);
    expect(peers.filter((peer) => peer.isHost())).toHaveLength(1);
  }
  expect(peers[0]?.client.playerId).toBe(ids.find((id) => id === peers[0]?.client.playerId));

  // Newcomers never get the id of somebody who played before.
  const late = room.join();
  await room.run(1000);
  expect(ids).not.toContain(late.client.playerId);
});

test('after a crash the old host stays for a while, then is removed', async () => {
  const room = createPeers();
  const old = room.join();
  await room.run(100);
  const [a, b] = [room.join(), room.join()];
  await room.run(1000);
  const oldId = old.client.playerId;
  room.stopHost([old, a, b], false); // no goodbye: the others only notice the silence
  await room.run(8000);
  expect([a, b].map(({ client }) => client.status.state)).toEqual(['connected', 'connected']);
  expect(room.host()?.playerIds).toContain(oldId);
  await room.run(12_000);
  expect(room.host()?.playerIds).not.toContain(oldId);
  expect(room.host()?.playerIds).toHaveLength(2);
});

test('players who do not make it to the new host are removed', async () => {
  const room = createPeers();
  const peers = [room.join()];
  await room.run(100);
  peers.push(room.join(), room.join());
  await room.run(1000);
  const lost = peers[2];
  lost?.client.close();
  room.stopHost(peers, true); // before the news about the lost player gets around
  await room.run(1000);
  expect(room.host()?.playerIds).toHaveLength(2);
  await room.run(11_000);
  expect(room.host()?.playerIds).toEqual([peers[1]?.client.playerId]);
});

test('a handover does not contain what is needed to pose as another player', async () => {
  const room = createPeers();
  const peers = [room.join()];
  await room.run(100);
  peers.push(room.join());
  await room.run(1000);
  room.stopHost(peers, true);
  await room.run(1000);
  const text = JSON.stringify(room.handovers.at(-1), (_key, value) =>
    value instanceof Map ? [...value] : value instanceof Uint8Array ? [...value] : value,
  );
  expect(room.handovers.at(-1)?.players).toHaveLength(2);
  expect(text).not.toContain('peer-token');
});

test('a host that is not migratable hands nothing out', async () => {
  const world = new World();
  const seen: unknown[] = [];
  let cut = () => {};
  const { client } = world.join({
    async connect(handover) {
      seen.push(handover);
      const transport = world.connect();
      cut = () => transport.onClose?.(false);
      return transport;
    },
  });
  await world.run(1000);
  cut();
  await world.run(1000);
  expect(client.status.state).toBe('connected');
  expect(seen).toEqual([undefined, undefined]);
});
