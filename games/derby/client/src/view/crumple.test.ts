import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { createCar, type Dents } from '../../../rules/index.ts';
import { crumple } from './crumple.ts';

const none = createCar(0).dents;
const bend = (point: [number, number, number], dents: Partial<Dents>) => {
  const result = new THREE.Vector3(...point);
  crumple(result, { ...none, ...dents }, 3);
  return result;
};

describe('crumple', () => {
  test('leaves a car without dents alone', () => {
    expect(bend([0.9, 0.2, 2.2], {}).toArray()).toEqual([0.9, 0.2, 2.2]);
  });

  test('shortens the corner that was hit, and hardly the other one', () => {
    const left = bend([0.9, 0.1, 2.2], { frontLeft: 100 });
    const right = bend([-0.9, 0.1, 2.2], { frontLeft: 100 });
    expect(left.z).toBeLessThan(1.8);
    expect(right.z).toBeGreaterThan(2.1);
    expect(bend([0.9, 0.1, -2.2], { frontLeft: 100 }).z).toBeCloseTo(-2.2);
  });

  test('pushes doors in, but not through the driver', () => {
    const { x } = bend([0.93, 0.1, 0], { left: 100 });
    expect(x).toBeLessThan(0.8);
    expect(x).toBeGreaterThan(0.4);
  });
});
