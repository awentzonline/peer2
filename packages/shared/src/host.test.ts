import { expect, test } from 'vitest';
import { GameHost } from './host.ts';
import { parseClientMessage, type ServerMessage } from './protocol.ts';
import { ARENA_HALF_SIZE, PLAYER_SPEED, step, TICK_RATE } from './sim.ts';

const world = { tick: 0, players: { a: { x: 0, z: 0, hue: 0 } } };

test('diagonal movement is no faster than straight movement', () => {
  const next = step(world, new Map([['a', { x: 1, z: 1 }]]));
  const { x, z } = next.players.a ?? { x: 0, z: 0 };
  expect(Math.hypot(x, z)).toBeCloseTo(PLAYER_SPEED / TICK_RATE);
  expect(next.tick).toBe(1);
});

test('players stay inside the arena', () => {
  let current = world;
  for (let i = 0; i < 1000; i++) current = step(current, new Map([['a', { x: 1, z: 0 }]])) as never;
  expect(current.players.a.x).toBe(ARENA_HALF_SIZE);
});

test.each([
  'nope',
  'null',
  '{"t":"other"}',
  '{"t":"input"}',
  '{"t":"input","input":null}',
  '{"t":"input","input":{"x":5,"z":0}}',
  '{"t":"input","input":{"x":"1","z":0}}',
])('rejects malformed client message %s', (raw) => {
  expect(parseClientMessage(raw)).toBeNull();
});

test('host welcomes, simulates and removes players', () => {
  const host = new GameHost();
  const seen: ServerMessage[] = [];
  host.connect('a', (message) => seen.push(message));
  host.connect('b', () => {});
  host.receive('a', JSON.stringify({ t: 'input', input: { x: 0, z: 1 } }));
  host.tick();
  host.disconnect('b');
  host.tick();

  const [welcome, first, second] = seen;
  expect(welcome).toEqual({ t: 'welcome', playerId: 'a' });
  if (first?.t !== 'snapshot' || second?.t !== 'snapshot') throw new Error('expected snapshots');
  expect(Object.keys(first.world.players)).toEqual(['a', 'b']);
  expect(first.world.players.a?.z).toBeGreaterThan(0);
  expect(Object.keys(second.world.players)).toEqual(['a']);
});
