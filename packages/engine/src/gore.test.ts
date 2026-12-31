import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import type { AnimatedModel } from './animated-model.ts';
import { Gore } from './gore.ts';
import { Ropes } from './ropes.ts';
import { getWet } from './wet.ts';

const COLORS = ['pink', 'red'] as const;
const still = { x: 0, y: 0, z: 0 };
const lengthOf = (line: readonly THREE.Vector3[]) =>
  line.slice(1).reduce((sum, at, i) => sum + at.distanceTo(line[i] ?? at), 0);

function run(what: { update(delta: number): void }, seconds: number): void {
  for (let i = 0; i < seconds * 60; i++) what.update(1 / 60);
}

test('ropes come to rest on uneven ground, as long as they were', () => {
  const heightAt = (x: number, z: number) => 0.3 * Math.sin(x) + 0.2 * z;
  let landed = 0;
  const ropes = new Ropes(heightAt, 4, () => landed++);
  const velocity = { x: 1, y: 3, z: 0 };
  ropes.add({ at: { x: 0, y: 1.5, z: 0 }, length: 1.5, radius: 0.03, velocity, colors: COLORS });
  run(ropes, 12);
  const [line = []] = ropes.lines;
  expect(landed).toBe(1);
  expect(lengthOf(line)).toBeGreaterThan(1.3);
  expect(lengthOf(line)).toBeLessThan(1.7);
  for (const { x, y, z } of line) expect(Math.abs(y - heightAt(x, z))).toBeLessThan(0.1);
  const before = line.map((at) => at.clone());
  run(ropes, 1);
  expect(line).toEqual(before);
});

test('ropes follow what they are tied to, until it has gone', () => {
  const ropes = new Ropes(() => 0, 4);
  const hook = new THREE.Object3D();
  hook.position.y = 1;
  hook.updateMatrixWorld();
  const rope = { at: still, length: 1, radius: 0.03, velocity: still, colors: COLORS };
  ropes.add({ ...rope, ends: [hook] });
  run(ropes, 6);
  const end = () => ropes.lines[0]?.[0] ?? new THREE.Vector3();
  expect(end().distanceTo(hook.position)).toBeLessThan(0.01);

  hook.position.x = 0.5;
  hook.updateMatrixWorld();
  run(ropes, 1);
  expect(end().distanceTo(hook.position)).toBeLessThan(0.01);

  hook.position.x = 50;
  hook.updateMatrixWorld();
  run(ropes, 3);
  expect(end().x).toBeLessThan(2);
  expect(end().y).toBeLessThan(0.1);
});

test('ropes let go at one end when they are pulled apart', () => {
  const ropes = new Ropes(() => 0, 4);
  const [near, far] = [new THREE.Object3D(), new THREE.Object3D()];
  const rope = { at: still, length: 1, radius: 0.03, velocity: still, colors: COLORS };
  ropes.add({ ...rope, ends: [near, far] });
  const long = () => {
    const [line = []] = ropes.lines;
    return line[0]?.distanceTo(line.at(-1) ?? still) ?? 0;
  };
  for (let i = 0; i < 180; i++) {
    far.position.x = i * 0.03;
    far.updateMatrixWorld();
    ropes.update(1 / 60);
    expect(long()).toBeLessThan(1.6);
  }
});

test('whoever is taken away stops bleeding, and lets go of their guts', () => {
  const parts = new THREE.Group();
  parts.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial()));
  if (parts.children[0]) parts.children[0].name = 'chunk';
  const gore = new Gore({ parts: { scene: parts }, heightAt: () => 0, play: () => {} });
  const ropes = new Ropes(() => 0, 2);
  const opening = new THREE.Object3D();
  opening.position.y = 1;
  const body = new THREE.Group().add(opening);
  const stage = new THREE.Scene().add(body, gore.object);
  gore.shoot({ wound: () => opening } as unknown as AnimatedModel, {
    ...{ part: 'spine', at: new THREE.Vector3() },
  });
  ropes.add({
    ...{ at: still, length: 1, radius: 0.03, velocity: still, colors: COLORS, ends: [opening] },
  });
  const bleeds = vi.spyOn(opening, 'getWorldPosition');
  run(gore, 0.5);
  run(ropes, 3);
  expect(bleeds).toHaveBeenCalled();
  expect(ropes.lines[0]?.[0]?.y).toBeCloseTo(1, 1);

  stage.remove(body);
  bleeds.mockClear();
  run(gore, 0.5);
  expect(bleeds).not.toHaveBeenCalled();
  run(ropes, 3);
  expect(ropes.lines[0]?.[0]?.y).toBeLessThan(0.1);
});

test('rabbits have smaller guts than people, and there are several of some', () => {
  const scene = new THREE.Group();
  for (const name of ['guts', 'guts_2', 'ribs']) {
    const part = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.3, 0.3),
      new THREE.MeshLambertMaterial(),
    );
    part.name = name;
    scene.add(part);
  }
  const gore = new Gore({ parts: { scene }, heightAt: () => 0, play: () => {} });
  const thrown = () => {
    const found: THREE.Mesh[] = [];
    gore.object.traverse((child) => {
      if (child instanceof THREE.Mesh && child.name === 'guts') found.push(child);
    });
    return found;
  };
  const up = new THREE.Vector3(0, 1, 0);
  gore.throwBits(
    Array.from({ length: 30 }, () => 'guts'),
    up,
    3,
  );
  expect(new Set(thrown().map(({ geometry }) => geometry)).size).toBe(2);
  const smallest = Math.min(...thrown().map(({ scale }) => scale.x));
  gore.clear();
  gore.throwBits(['guts'], up, 3, 0.3);
  expect(thrown()).toHaveLength(1);
  expect(thrown()[0]?.scale.x).toBeLessThan(smallest / 2);
});

test('copies of a wet material stay wet, so that rehearsing with them compiles the right shader', () => {
  const wet = getWet({ vertexColors: true });
  const copy = wet.clone();
  expect(copy.onBeforeCompile).toBe(wet.onBeforeCompile);
  expect(copy.customProgramCacheKey()).not.toBe(
    new THREE.MeshPhongMaterial().customProgramCacheKey(),
  );
});
