import { decode, encode } from '@peer/net';
import { describe, expect, test, vi } from 'vitest';
import { type Input, input } from './entities.ts';
import { atOffset, chaseAt, groundHeight, heightAt, roadYaw } from './land.ts';
import { reachOf, wayOf } from './shots.ts';
import { alien, fight, none, put, Scene } from './testing.ts';
import { createTruck, isOver, laneOf, toTruck } from './truck.ts';
import { CHASE, CLIFF, LEVEL } from './tuning.ts';

// The game may be without one, but it still has to work.
vi.mock('./tuning.ts', async (original) => ({ ...(await original<object>()), CHASE_ON: true }));

describe('a chase', () => {
  const at = (x: number) => ({ x, z: atOffset(x, 0), yaw: roadYaw(x) });
  /** Somebody who looks where the road goes, and slows down when it bends. */
  const follow = ({ truck }: Scene, offset = -5): Partial<Input> => {
    const x = truck.x + 9;
    const way = toTruck(truck, x, truck.y, atOffset(x, offset));
    const sharp = Math.abs(Math.atan2(way.z, way.x));
    return { drive: truck.vx > 15 - 12 * sharp ? 0 : 1, steer: Math.atan2(way.z, way.x) * 2.5 };
  };
  const sent = (wish: Partial<Input>) => decode(input, encode(input, { ...none, ...wish }));

  test('can be driven, and ends wherever on the road that led', () => {
    for (const slot of [0, 3]) {
      const scene = new Scene({ ...at(CHASE.from), z: laneOf({ slot }), slot });
      let widest = 0;
      for (let i = 0; i < 1800 && scene.truck.x < CHASE.to + 40; i++) {
        scene.run(1, sent(follow(scene)));
        expect(isOver(scene.truck)).toBe(false);
        widest = Math.max(widest, Math.abs(scene.truck.yaw));
      }
      expect(scene.truck.x).toBeGreaterThan(CHASE.to);
      expect(widest).toBeGreaterThan(0.4);
      expect(scene.truck.wrecked).toBe(0);
      // That is where `follow` keeps it.
      expect(Math.abs(scene.truck.z + 5)).toBeLessThan(2);
      expect(Math.abs(scene.truck.yaw)).toBeLessThan(0.1);
    }
  });

  test('people only aim ahead or back where it is seen from the side', () => {
    const scene = new Scene({ x: 90 }).run(60, { drive: 1, aimZ: 30 });
    expect(scene.truck).toMatchObject({ z: 0, yaw: 0, vz: 0 });
    expect(scene.people.every(({ turn }) => turn === 0)).toBe(true);
  });

  test('the road is straight wherever the camera is at the side', () => {
    for (let x = LEVEL.min; x <= LEVEL.max; x++) {
      if (chaseAt(x) < 1) expect(Math.abs(atOffset(x, 0))).toBeLessThan(0.01);
    }
    expect(heightAt(520, atOffset(520, CLIFF.edge + 8))).toBeLessThan(groundHeight(520) - 40);
    expect(heightAt(520, atOffset(520, CLIFF.edge - 0.1))).toBeGreaterThan(groundHeight(520) - 1);
  });

  test('a cliff kills everybody who is on the truck', () => {
    const scene = new Scene(at(500));
    scene.until(() => isOver(scene.truck), 150, { drive: 1, steer: 1 });
    scene.until(() => scene.truck.wrecked > 0, 120);
    expect(scene.all('body').filter(({ cause }) => cause === 'fall')).toHaveLength(4);
    expect(scene.truck.y).toBeLessThan(groundHeight(scene.truck.x) - 35);
  });

  test('a wall and a fence only cost some paint', () => {
    for (const x of [360, 500]) {
      const scene = new Scene(at(x)).run(120, { drive: 1, steer: -1 });
      expect(scene.truck.wrecked).toBe(0);
      expect(heightAt(scene.truck.x, scene.truck.z)).toBeCloseTo(groundHeight(scene.truck.x), 0);
    }
  });

  test('distance to the side counts for bullets', () => {
    const aside = alien({ x: 535, z: atOffset(535, 0) - 5, cooldown: 255 });
    const scene = new Scene(at(520), { ...aside, health: 60 });
    const aim = () => ({
      aimX: (scene.alien()?.x ?? 0) - scene.truck.x,
      aimY: (scene.alien()?.y ?? 0) + 0.8 - scene.truck.y,
      aimZ: (scene.alien()?.z ?? 0) - scene.truck.z,
    });
    const { x, y, z } = scene.truck;
    expect(reachOf(scene.world, { x, y: y + 1, z }, wayOf(0, 0), 14).id).toBe(0);
    for (let i = 0; i < 300 && scene.alien()?.action !== 'dead'; i++)
      scene.run(1, { fire: true, ...aim() });
    expect(scene.alien()?.cause).toBe('bullet');
  });

  test('trucks do not drive through each other', () => {
    const scene = new Scene(at(500));
    const other = createTruck({ slot: 1, paint: 1, x: 500 });
    put(scene, 4500, { ...other, z: atOffset(500, -1) });
    scene.run(30);
    const [a, b] = scene.all('truck');
    expect(Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.z ?? 0) - (b?.z ?? 0))).toBeGreaterThan(1.9);
  });

  test('nobody stays behind the truck, where they could not be seen', () => {
    const scene = new Scene({ x: 400 }, alien({ x: 340 })).run(2);
    expect((scene.alien()?.x ?? 0) - scene.truck.x).toBeGreaterThan(40);
  });

  // Slow while all the other tests run as well.
  test('a whole fight fits its codecs, and does not depend on the order', { timeout: 20_000 }, () =>
    fight(CLIFF.from),
  );
});
