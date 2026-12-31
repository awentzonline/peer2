import * as THREE from 'three';
import {
  atOffset,
  CLIFF,
  chaseAt,
  groundHeight,
  isOver,
  offsetOf,
  roadYaw,
} from '../../../rules/index.ts';

const SIDE = { away: 20, up: 2.4, fov: 38, far: 420 };
const BEHIND = { away: 10.5, up: 5.2, fov: 58, far: 330, ahead: 11 };

/** A truck, or a bunch of people. */
export interface Watched {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
}

/**
 * Watches a truck or people from the side, or from behind where the road is made for that. In between it swings
 * around the truck. It looks ahead to where the truck goes and where it aims.
 */
export class TruckCamera {
  readonly camera = new THREE.PerspectiveCamera(SIDE.fov, 1, 0.5, SIDE.far);
  /** How far it has swung: 0 is at the side, 1 is behind. */
  swung = 0;
  readonly #at = new THREE.Vector3();
  #heading = 0;
  #started = false;
  #shake = 0;

  shake(strength: number): void {
    this.#shake = Math.min(1.2, this.#shake + strength);
  }

  /** `pointer` goes from -1 to 1. */
  update(truck: Watched, pointer: { x: number; y: number }, delta: number, time: number): void {
    const { camera } = this;
    const swung = chaseAt(truck.x);
    const over = isOver(truck);
    const wanted = new THREE.Vector3(
      truck.x + (Math.max(-5, Math.min(5, truck.vx * 0.3)) + pointer.x * 3.5) * (1 - swung),
      truck.y + 3 + Math.max(0, pointer.y) * 1.8 * (1 - swung) - 1.6 * swung,
      // Not all the way across the road, or nobody would see that they get anywhere.
      truck.z * (1 - 0.45 * (1 - swung)),
    );
    // It does not jump after them.
    if (over) {
      wanted.y = groundHeight(truck.x) + 2;
      wanted.z = atOffset(truck.x, Math.min(offsetOf(truck.x, truck.z), CLIFF.edge + 1));
    }
    // Steering turns it a bit, but the road more, or aiming would be hard.
    const heading = roadYaw(truck.x + 5) * 0.55 + truck.yaw * 0.45;
    if (!this.#started || this.#at.distanceTo(wanted) > 30) {
      this.#at.copy(wanted);
      this.#heading = heading;
    }
    this.#started = true;
    const follow = (rate: number, chasing: number) =>
      1 - Math.exp(-delta * (rate + (chasing - rate) * swung));
    this.#at.x += (wanted.x - this.#at.x) * follow(4.5, 14);
    this.#at.y += (wanted.y - this.#at.y) * follow(3.5, 6);
    this.#at.z += (wanted.z - this.#at.z) * follow(4, 14);
    this.#heading += (heading - this.#heading) * (1 - Math.exp(-delta * 3.5));
    this.swung = swung;
    this.#shake *= Math.exp(-delta * 6);
    const rattle = (speed: number) => Math.sin(time * speed) * this.#shake * 0.35;

    const mix = (side: number, behind: number) => side + (behind - side) * swung;
    // Narrow windows see as much of the road, from further away.
    const away = mix(SIDE.away * Math.max(1, 1.6 / camera.aspect), BEHIND.away);
    const around = mix(Math.PI / 2, Math.PI + this.#heading);
    const { x, y, z } = this.#at;
    camera.position.set(
      x + Math.cos(around) * away + rattle(61),
      y + mix(SIDE.up, BEHIND.up - 1.4) + rattle(73),
      z + Math.sin(around) * away,
    );
    const aside = this.#heading + pointer.x * 0.16;
    const look = new THREE.Vector3(
      x + rattle(53) * 0.5 + Math.cos(aside) * BEHIND.ahead * swung,
      y + pointer.y * 0.8 * swung,
      z + Math.sin(aside) * BEHIND.ahead * swung,
    );
    // Whoever goes over the edge is worth a look.
    if (over) look.lerp(new THREE.Vector3(truck.x, truck.y, truck.z), 0.85);
    camera.lookAt(look);
    const fov = mix(SIDE.fov, BEHIND.fov + Math.min(8, Math.hypot(truck.vx, truck.vz) * 0.35));
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov = fov;
      camera.far = mix(SIDE.far, BEHIND.far);
      camera.updateProjectionMatrix();
    }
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
