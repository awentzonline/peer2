import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { type Car, createCar } from '../../../rules/index.ts';
import { CarCamera, type ViewMode } from './cameras.ts';

/** Drives straight along +z, and tells where the camera looks: 1 is ahead, -1 to the rear. */
function drive(mode: ViewMode) {
  const view = new CarCamera();
  view.mode = mode;
  const body = new THREE.Object3D();
  return (seconds: number, throttle: number, vz: number, lookBack = false) => {
    const base = createCar(0);
    const controls = { ...base.controls, throttle };
    const car: Car = { ...base, x: 0, z: 0, vz, controls, rotation: { x: 0, y: 0, z: 0, w: 1 } };
    body.position.set(car.x, car.y, car.z);
    body.updateMatrixWorld();
    for (let t = 0; t < seconds; t += 1 / 60) view.update(car, body, lookBack, 1 / 60, t);
    return view.camera.getWorldDirection(new THREE.Vector3()).z;
  };
}

describe.each(['chase', 'driver'] as const)('%s view', (mode) => {
  test('turns to the rear when the driver keeps reversing, and back afterwards', () => {
    const look = drive(mode);
    expect(look(1, 1, 10)).toBeGreaterThan(0.8);
    expect(look(0.5, -1, -6)).toBeGreaterThan(0.8); // only backing off
    expect(look(2, -1, -6)).toBeLessThan(-0.8);
    expect(look(1, -1, 0)).toBeLessThan(-0.8); // hit something
    expect(look(1.5, 1, 3)).toBeGreaterThan(0.8);
  });

  test('ignores braking and being pushed backwards', () => {
    const look = drive(mode);
    expect(look(2, -1, 10)).toBeGreaterThan(0.8);
    expect(look(2, 0, -6)).toBeGreaterThan(0.8);
  });

  test('the look-back key shows the other side', () => {
    const look = drive(mode);
    expect(look(0.1, 1, 10, true)).toBeLessThan(-0.8);
    look(3, -1, -6);
    expect(look(0.1, -1, -6, true)).toBeGreaterThan(0.8);
  });
});
