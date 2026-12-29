import { AnimatedModel, getPart } from '@peer/engine';
import * as THREE from 'three';
import type { Wagon } from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';

const WHEELS = [
  { part: 'wheel_front', z: 1.1, radius: 0.52 },
  { part: 'wheel_rear', z: -1.05, radius: 0.68 },
];

/** A covered wagon with its two oxen. */
export class WagonView {
  readonly object = new THREE.Group();
  readonly #wheels: { object: THREE.Object3D; radius: number }[] = [];
  readonly #oxen: AnimatedModel[];
  #speed = 0;
  #seen = false;

  constructor(assets: GameAssets) {
    const add = (name: string, x: number, y: number, z: number) => {
      const part = getPart(assets.props, name).clone();
      part.position.set(x, y, z);
      part.traverse((child) => {
        child.castShadow = child.receiveShadow = child instanceof THREE.Mesh;
      });
      this.object.add(part);
      return part;
    };
    add('wagon', 0, 0, 0);
    for (const { part, z, radius } of WHEELS) {
      for (const x of [0.88, -0.88]) {
        this.#wheels.push({ object: add(part, x, radius, z), radius });
      }
    }
    this.#oxen = [0.52, -0.52].map((x, i) => {
      const ox = new AnimatedModel(assets.ox);
      if (i === 1) ox.tint('#d8c0a8');
      ox.object.position.set(x, 0, 3.6);
      this.object.add(ox.object);
      return ox;
    });
  }

  update(wagon: Wagon, heightAt: (x: number, z: number) => number, delta: number): void {
    const { x, z, yaw, broken } = wagon;
    const { position, rotation } = this.object;
    const moved = Math.hypot(x - position.x, z - position.z);
    if (this.#seen && delta > 0 && moved < 3) {
      this.#speed += (moved / delta - this.#speed) * Math.min(1, delta * 8);
    }
    this.#seen = true;
    const { sin, cos } = { sin: Math.sin(yaw), cos: Math.cos(yaw) };
    // Stands on all four wheels, also on a slope.
    const front = heightAt(x + sin * 2.6, z + cos * 2.6);
    const rear = heightAt(x - sin * 1.4, z - cos * 1.4);
    const left = heightAt(x + cos, z - sin);
    const right = heightAt(x - cos, z + sin);
    const y = heightAt(x, z);
    position.set(x, y, z);
    rotation.order = 'YXZ';
    const jolt = Math.sin(performance.now() / 90) * Math.min(1, this.#speed / 3) * 0.008;
    rotation.set(
      -Math.atan2(front - rear, 4),
      yaw,
      Math.atan2(left - right, 2) * 0.8 + jolt + (broken ? 0.13 : 0),
    );
    for (const { object, radius } of this.#wheels)
      object.rotation.x += moved < 3 ? moved / radius : 0;
    for (const [i, ox] of this.#oxen.entries()) {
      if (this.#speed > 0.2) ox.play('walk', this.#speed / 1.5 + i * 0.03);
      else ox.play('idle', 1 + i * 0.13);
      ox.update(delta);
    }
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const ox of this.#oxen) ox.dispose();
  }
}
