import * as THREE from 'three';
import {
  distance as distanceTo,
  groundHeight,
  type Land,
  PLAYER,
  type Player,
  type Wagon,
} from '../../../rules/index.ts';

const FREE = { distance: 5.2, aside: 0.65, height: 1.75, fov: 62 };
const AIMED = { distance: 2.1, aside: 0.62, height: 1.68, fov: 40 };

function isInside(wagon: Wagon, x: number, z: number, above: number): boolean {
  const { sin, cos } = { sin: Math.sin(wagon.yaw), cos: Math.cos(wagon.yaw) };
  const along = (x - wagon.x) * sin + (z - wagon.z) * cos;
  const aside = (x - wagon.x) * cos - (z - wagon.z) * sin;
  return above < 3.3 && Math.abs(aside) < 1.5 && along > -2.4 && along < 2.6;
}

/** Looks over the right shoulder of a player, closer when they aim. */
export class ShoulderCamera {
  readonly camera = new THREE.PerspectiveCamera(FREE.fov, 1, 0.1, 460);
  #aimed = 0;
  #shake = 0;
  /** Smooths steps in the ground. */
  #y: number | undefined;

  shake(strength: number): void {
    this.#shake = Math.max(this.#shake, strength);
  }

  update(
    player: Player,
    { yaw, pitch }: { yaw: number; pitch: number },
    land: Land,
    wagons: Iterable<Wagon>,
    delta: number,
  ): void {
    const down = player.down > 0;
    this.#aimed += (Number(player.aiming) - this.#aimed) * (1 - Math.exp(-delta * 13));
    this.#shake *= Math.exp(-delta * 8);
    const mix = (key: keyof typeof FREE) =>
      THREE.MathUtils.lerp(FREE[key], AIMED[key], this.#aimed);
    this.camera.fov = mix('fov') + Math.min(5, Math.hypot(player.vx, player.vz) * 0.6);
    this.camera.updateProjectionMatrix();

    const jumped = this.#y === undefined || Math.abs(player.y - this.#y) > 4;
    this.#y = jumped
      ? player.y
      : (this.#y ?? 0) + (player.y - (this.#y ?? 0)) * (1 - Math.exp(-delta * 16));
    const { sin, cos } = Math;
    const ahead = new THREE.Vector3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch));
    const aside = mix('aside');
    const pivot = new THREE.Vector3(
      player.x - cos(yaw) * aside,
      (this.#y ?? 0) + (down ? 0.8 : mix('height')),
      player.z + sin(yaw) * aside,
    );
    // Comes closer rather than going into a hill or a wagon.
    const near = [...wagons].filter((wagon) => distanceTo(wagon, player) < 14);
    let distance = down ? 7 : mix('distance');
    for (let t = 0.5; t < distance; t += 0.4) {
      const x = pivot.x - ahead.x * t;
      const z = pivot.z - ahead.z * t;
      const above = pivot.y - ahead.y * t - groundHeight(land, x, z);
      if (above > 0.3 && !near.some((wagon) => isInside(wagon, x, z, above))) continue;
      distance = Math.max(0.6, t - 0.4);
      break;
    }
    const { position } = this.camera;
    position.copy(pivot).addScaledVector(ahead, -distance);
    position.x += (Math.random() - 0.5) * this.#shake;
    position.y += (Math.random() - 0.5) * this.#shake;
    this.camera.lookAt(position.clone().add(ahead));
  }

  /** Before there is anybody to follow: the camp in Missouri, from a hill. */
  wait(land: Land, time: number): void {
    const angle = 0.6 + Math.sin(time * 0.05) * 0.4;
    const x = 4 - Math.sin(angle) * 24;
    const z = 3 - Math.cos(angle) * 24;
    this.camera.position.set(x, groundHeight(land, x, z) + 6, z);
    this.camera.lookAt(6, groundHeight(land, 6, 3) + PLAYER.swimDepth, 3);
  }
}
