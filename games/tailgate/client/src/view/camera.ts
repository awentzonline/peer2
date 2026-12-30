import * as THREE from 'three';
import { laneOf, type Truck } from '../../../rules/index.ts';

const DISTANCE = 20;

/** Watches a truck from the side, and looks ahead to where it goes and where it aims. */
export class SideCamera {
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.5, 420);
  readonly #at = new THREE.Vector3();
  #started = false;
  #shake = 0;

  shake(strength: number): void {
    this.#shake = Math.min(1.2, this.#shake + strength);
  }

  /** `pointer` goes from -1 to 1. */
  update(truck: Truck, pointer: { x: number; y: number }, delta: number, time: number): void {
    const x = truck.x + Math.max(-5, Math.min(5, truck.vx * 0.3)) + pointer.x * 3.5;
    const y = truck.y + 3 + Math.max(0, pointer.y) * 1.8;
    const wanted = new THREE.Vector3(x, y, laneOf(truck));
    if (!this.#started || this.#at.distanceTo(wanted) > 30) this.#at.copy(wanted);
    this.#started = true;
    this.#at.x += (wanted.x - this.#at.x) * Math.min(1, delta * 4.5);
    this.#at.y += (wanted.y - this.#at.y) * Math.min(1, delta * 3.5);
    this.#at.z += (wanted.z - this.#at.z) * Math.min(1, delta * 4);
    this.#shake *= Math.exp(-delta * 6);
    const rattle = (speed: number) => Math.sin(time * speed) * this.#shake * 0.35;
    // Narrow windows see as much of the road, from further away.
    const away = DISTANCE * Math.max(1, 1.6 / this.camera.aspect);
    this.camera.position.set(
      this.#at.x + rattle(61),
      this.#at.y + 2.4 + rattle(73),
      this.#at.z + away,
    );
    this.camera.lookAt(this.#at.x + rattle(53) * 0.5, this.#at.y, this.#at.z);
  }

  /** Before anybody drives. */
  idle(ground: number, x: number, time: number): void {
    this.camera.position.set(x + Math.sin(time * 0.1) * 12, ground + 6, 22);
    this.camera.lookAt(x + Math.sin(time * 0.1) * 12, ground + 4, 0);
  }

  get at(): THREE.Vector3 {
    return this.#at;
  }
}
