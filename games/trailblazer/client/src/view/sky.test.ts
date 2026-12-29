import * as THREE from 'three';
import { expect, test } from 'vitest';
import { DAY_TICKS } from '../../../rules/index.ts';
import { Sky } from './sky.ts';

/** How bright flat ground and a slope are, for each part of a day. */
function brightness(sky: Sky, clock: number): number[] {
  sky.update(clock, { x: 0, y: 0, z: 0 }, new THREE.Vector3());
  let sun: THREE.DirectionalLight | undefined;
  let ambient: THREE.HemisphereLight | undefined;
  sky.object.traverse((child) => {
    if (child instanceof THREE.DirectionalLight) sun = child;
    if (child instanceof THREE.HemisphereLight) ambient = child;
  });
  if (!sun || !ambient) throw new Error('No light');
  const way = sun.position.clone().sub(sun.target.position).normalize();
  const all = ambient.color.g * ambient.intensity;
  const slopes = [
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(1, 1, 0),
    new THREE.Vector3(-1, 1, 0),
  ];
  return slopes.map(
    (up) =>
      all + (sun?.color.g ?? 0) * (sun?.intensity ?? 0) * Math.max(0, way.dot(up.normalize())),
  );
}

test('the light on the ground never jumps, all day long', () => {
  const sky = new Sky();
  const steps = 2000;
  const jumps: string[] = [];
  let last = brightness(sky, 0);
  for (let i = 1; i <= steps; i++) {
    const now = brightness(sky, ((i % steps) / steps) * DAY_TICKS);
    const change = Math.max(...now.map((value, j) => Math.abs(value - (last[j] ?? 0))));
    if (change > 0.05) jumps.push(`${change.toFixed(2)} at ${i / steps}`);
    last = now;
  }
  expect(jumps).toEqual([]);
});
