import { advance, bitCost } from '@peer/net';
import { expect, test } from 'vitest';
import { ARENA_HALF_SIZE, game, PLAYER_SPEED, type PlayerInput } from './game.ts';

const run = (input: PlayerInput, ticks: number) => {
  let entities = game.join(new Map(), 3);
  for (let tick = 1; tick <= ticks; tick++) {
    entities = advance(game, entities, new Map([[3, input]]), tick);
  }
  const body = entities.get(3);
  if (!body) throw new Error('player disappeared');
  return body;
};

test('diagonal movement is no faster than straight movement', () => {
  const { vx, vz } = run({ x: 1, z: 1 }, 30);
  expect(Math.hypot(vx, vz)).toBeCloseTo(PLAYER_SPEED, 1);
});

test('players stay inside the arena and stop completely', () => {
  expect(run({ x: 1, z: 0 }, 300).x).toBe(ARENA_HALF_SIZE);
  let entities = new Map([[3, run({ x: 1, z: -1 }, 20)]]) as ReturnType<typeof game.join>;
  for (let tick = 1; tick < 60; tick++) entities = advance(game, entities, new Map(), tick);
  expect(entities.get(3)).toMatchObject({ vx: 0, vz: 0 });
});

test('interpolation turns the short way round', () => {
  const body = run({ x: 0, z: 0 }, 1);
  const { facing } = game.interpolate({ ...body, facing: 3 }, { ...body, facing: -3 }, 0.5);
  expect(Math.abs(facing)).toBeCloseTo(Math.PI);
});

test('a moving player fits in a few bytes per snapshot', () => {
  const before = run({ x: 1, z: 1 }, 20);
  const after = run({ x: 1, z: 1 }, 21);
  expect(bitCost(game.entity, after)).toBe(69);
  expect(bitCost(game.entity, after, before)).toBeLessThan(40);
});
