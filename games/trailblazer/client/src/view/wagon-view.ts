import { AnimatedModel, getPart } from '@peer/engine';
import * as THREE from 'three';
import type { Wagon } from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';

/** The paint of the boards, by slot, so that everybody can tell the wagons apart. */
const PAINTS = ['#7a9aa3', '#8b9868', '#ad6a55'];
/** Where the front axle carries the bed, which tilts around it when a rear wheel is gone. */
const KINGPIN = { y: 0.8, z: 1.1 };
/** How the bed lies then, with the end of its rear axle on the ground. */
const FALLEN = { pitch: -0.115, roll: -0.26 };
const FRONT = { part: 'wheel_front', z: 1.1, radius: 0.52 };
const REAR = { part: 'wheel_rear', z: -1.05, radius: 0.68 };
const ASIDE = 0.88;
/** How fast it falls, in parts of the whole way per second, and gets up when it is repaired. */
const FALL = 3.2;

interface Wheel {
  object: THREE.Object3D;
  radius: number;
}

/** A covered wagon with its two oxen. */
export class WagonView {
  readonly object = new THREE.Group();
  /** What tilts: the bed with all that it carries, and the rear wheels. */
  readonly #bed = new THREE.Group();
  readonly #wheels: Wheel[] = [];
  /** The wheel that comes off, and what is left of it on the ground. */
  readonly #lost: THREE.Object3D;
  readonly #wreck: THREE.Object3D;
  readonly #oxen: AnimatedModel[];
  readonly #paint: THREE.Material[] = [];
  #speed = 0;
  #seen = false;
  /** From 0, on all four wheels, to 1. */
  #fallen = 0;

  constructor(assets: GameAssets, slot = 0) {
    const add = (name: string, to: THREE.Object3D, x = 0, y = 0, z = 0) => {
      const part = getPart(assets.wagon, name).clone();
      part.position.set(x, y, z);
      part.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.castShadow = child.receiveShadow = true;
        if (child.material.name === 'Paint') child.material = this.#painted(child.material, slot);
      });
      to.add(part);
      return part;
    };
    this.#bed.position.set(0, KINGPIN.y, KINGPIN.z);
    this.object.add(this.#bed);
    add('wagon', this.#bed, 0, -KINGPIN.y, -KINGPIN.z);
    add('gear', this.object);
    const addWheel = ({ part, z, radius }: typeof FRONT, side: number) => {
      const isRear = part === REAR.part;
      const at = isRear ? { y: radius - KINGPIN.y, z: z - KINGPIN.z } : { y: radius, z };
      const object = add(part, isRear ? this.#bed : this.object, ASIDE * side, at.y, at.z);
      // The outer side of a wheel is not like its inner one.
      object.scale.x = side;
      object.rotation.x = part.length + side;
      this.#wheels.push({ object, radius });
      return object;
    };
    addWheel(FRONT, 1);
    addWheel(FRONT, -1);
    addWheel(REAR, -1);
    this.#lost = addWheel(REAR, 1);
    this.#wreck = add('wheel_broken', this.object);
    this.#oxen = [0.52, -0.52].map((x, i) => {
      const ox = new AnimatedModel(assets.ox);
      if (i === 1) ox.tint('#d8c0a8');
      ox.object.position.set(x, 0, 3.6);
      this.object.add(ox.object);
      return ox;
    });
  }

  /** Where the wheel comes off. */
  get corner(): THREE.Vector3 {
    return this.object.localToWorld(new THREE.Vector3(ASIDE, 0.2, REAR.z));
  }

  #painted(material: THREE.MeshLambertMaterial, slot: number): THREE.Material {
    const copy = material.clone();
    copy.color.set(PAINTS[slot % PAINTS.length] ?? '#ffffff');
    this.#paint.push(copy);
    return copy;
  }

  update(wagon: Wagon, heightAt: (x: number, z: number) => number, delta: number): void {
    const { x, z, yaw, broken, health } = wagon;
    const { position, rotation } = this.object;
    const moved = Math.hypot(x - position.x, z - position.z);
    if (this.#seen && delta > 0 && moved < 3) {
      this.#speed += (moved / delta - this.#speed) * Math.min(1, delta * 8);
    }
    const { sin, cos } = { sin: Math.sin(yaw), cos: Math.cos(yaw) };
    // Stands on all four wheels, also on a slope.
    const front = heightAt(x + sin * 2.6, z + cos * 2.6);
    const rear = heightAt(x - sin * 1.4, z - cos * 1.4);
    const left = heightAt(x + cos, z - sin);
    const right = heightAt(x - cos, z + sin);
    const y = heightAt(x, z);
    position.set(x, y, z);
    rotation.order = 'YXZ';
    rotation.set(-Math.atan2(front - rear, 4), yaw, Math.atan2(left - right, 2) * 0.8);
    // Whoever comes later finds it lying there.
    if (!this.#seen) this.#fallen = Number(broken);
    this.#seen = true;
    this.#lie(broken, delta);
    // A wheel wobbles more and more before it breaks.
    const wobble = 0.075 * Math.max(0, 0.6 - health / 100);
    for (const { object, radius } of this.#wheels) {
      object.rotation.x += moved < 3 ? moved / radius : 0;
      object.rotation.z = object === this.#lost ? wobble * 2 : wobble;
    }
    for (const [i, ox] of this.#oxen.entries()) {
      if (this.#speed > 0.2) ox.play('walk', this.#speed / 1.5 + i * 0.03);
      else ox.play('idle', 1 + i * 0.13);
      ox.update(delta);
    }
  }

  #lie(broken: boolean, delta: number): void {
    const goal = Number(broken);
    const step = Math.min(Math.abs(goal - this.#fallen), delta * FALL);
    this.#fallen += Math.sign(goal - this.#fallen) * step;
    const fallen = this.#fallen;
    // Faster and faster, until it hits the ground.
    const down = fallen * fallen;
    const jolt = Math.sin(performance.now() / 90) * Math.min(1, this.#speed / 3) * 0.008;
    this.#bed.rotation.set(FALLEN.pitch * down, 0, FALLEN.roll * down + jolt * (1 - fallen));
    this.#lost.visible = fallen === 0;
    this.#wreck.visible = fallen > 0;
    // It rolls out from under the wagon, and falls over against it.
    const { radius, z } = REAR;
    this.#wreck.position.set(
      ASIDE + 0.42 * fallen,
      radius + (0.16 - radius) * down,
      z - 0.25 * down,
    );
    this.#wreck.rotation.set(2.2 * fallen, 0, 1.36 * down, 'ZYX');
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const material of this.#paint) material.dispose();
    for (const ox of this.#oxen) ox.dispose();
  }
}
