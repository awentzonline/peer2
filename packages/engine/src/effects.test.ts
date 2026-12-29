import * as THREE from 'three';
import { expect, test } from 'vitest';
import { Debris } from './debris.ts';
import { Particles } from './particles.ts';

const slope = (x: number) => x * 0.4;

test('drops land on the ground, although they rarely ask where it is', () => {
  let asked = 0;
  const landed: number[] = [];
  const drops = new Particles(500, 'drops', {
    heightAt(x) {
      asked++;
      return slope(x);
    },
    land: ({ x, y }) => landed.push(slope(x) - y),
  });
  const at = { x: 0, y: 1.5, z: 0 };
  drops.burst({ at, color: 'red', count: 500, speed: 4, life: 60, gravity: 11 });
  let frames = 0;
  while (landed.length < 500 && frames < 600) {
    drops.update(1 / 60);
    frames++;
  }
  expect(landed).toHaveLength(500);
  // Not deeper than they fall in two frames.
  expect(Math.max(...landed)).toBeLessThan(0.6);
  expect(asked).toBeLessThan(500 * 20);
});

test('what lies still can be kicked again, and shared geometry outlives it', () => {
  const debris = new Debris(() => 0, 1);
  const geometry = new THREE.BoxGeometry(0.2, 0.1, 0.2);
  geometry.userData.shared = true;
  let disposed = false;
  geometry.addEventListener('dispose', () => {
    disposed = true;
  });
  const piece = new THREE.Mesh(geometry);
  piece.position.y = 1;
  debris.add(piece, { x: 1, y: 1, z: 0 });
  for (let i = 0; i < 1200; i++) debris.update(1 / 60);
  expect(piece.matrixAutoUpdate).toBe(false);
  expect(piece.matrix.elements[13]).toBeCloseTo(piece.position.y);

  const rested = piece.position.x;
  debris.kick(piece.position, { x: 10, y: 0, z: 0 }, 1);
  for (let i = 0; i < 30; i++) debris.update(1 / 60);
  expect(piece.matrixAutoUpdate).toBe(true);
  expect(piece.position.x).toBeGreaterThan(rested + 1);

  debris.add(new THREE.Mesh(new THREE.BoxGeometry()), { x: 0, y: 0, z: 0 });
  expect(piece.parent).toBeNull();
  expect(disposed).toBe(false);
});
