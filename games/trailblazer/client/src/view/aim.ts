import * as THREE from 'three';
import {
  bulletReach,
  type Entity,
  groundHeight,
  type Input,
  JOURNEY,
  type Land,
  type Player,
  RIFLE,
  SPECIES,
  type World,
} from '../../../rules/index.ts';

const MUZZLE_HEIGHT = 1.5;

export interface Aim extends Pick<Input, 'yaw' | 'pitch' | 'target'> {
  /** What is in the cross hairs. */
  on: Entity | undefined;
  /** Which way the flag in the cross hairs is from the player, if there is one. */
  flagYaw: number | undefined;
}

/** Radius and height of what a bullet can hit. */
function sizeOf(entity: Entity): { radius: number; height: number } | undefined {
  if (entity.kind === 'animal') return entity.mood === 'dead' ? undefined : SPECIES[entity.species];
  if (entity.kind === 'bandit' || entity.kind === 'pioneer') {
    return entity.action === 'dead' ? undefined : { radius: 0.45, height: 1.75 };
  }
  return undefined;
}

/**
 * The camera is not where the rifle is. This finds out what the player looks at, and which way the
 * rifle has to point to hit that.
 */
export function aimAt(camera: THREE.Camera, player: Player, world: World, land: Land): Aim {
  const ray = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const from = camera.position;
  // Nothing between the camera and the player.
  const nearest = Math.hypot(from.x - player.x, from.z - player.z) * 0.9;
  const wagons = [...world.values()].filter((entity) => entity.kind === 'wagon');
  const start = ray.clone().multiplyScalar(nearest).add(from);
  let distance = Math.min(
    groundAlong(from, ray, land),
    nearest + bulletReach(land, wagons, start, ray, RIFLE.range),
  );
  let target = 0;
  let on: Entity | undefined;
  for (const [id, entity] of world) {
    const size = sizeOf(entity);
    if (!size || !('x' in entity)) continue;
    const middle = new THREE.Vector3(entity.x, 0, entity.z);
    middle.y = groundHeight(land, entity.x, entity.z) + size.height / 2;
    const along = middle.clone().sub(from).dot(ray);
    if (along < nearest || along > distance + 1) continue;
    const off = ray.clone().multiplyScalar(along).add(from).sub(middle);
    // Forgiving far away, where a person is only a few pixels wide.
    const slack = 0.05 + along * 0.006;
    if (Math.hypot(off.x, off.z) > size.radius + slack) continue;
    if (Math.abs(off.y) > size.height / 2 + slack) continue;
    distance = along;
    target = id;
    on = entity;
  }
  const point = ray.multiplyScalar(distance).add(from);
  const x = point.x - player.x;
  const y = point.y - player.y - MUZZLE_HEIGHT;
  const z = point.z - player.z;
  const flagYaw = flagAlong(camera, player, world);
  return { yaw: Math.atan2(x, z), pitch: Math.atan2(y, Math.hypot(x, z)), target, on, flagYaw };
}

/** However high or low the player looks: poles are thin enough as it is. */
function flagAlong(camera: THREE.Camera, player: Player, world: World): number | undefined {
  const journey = world.get(JOURNEY);
  if (journey?.kind !== 'journey') return undefined;
  const ray = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).setY(0).normalize();
  let least = 0.05;
  let yaw: number | undefined;
  for (const { x, z } of journey.flags) {
    const to = new THREE.Vector3(x - camera.position.x, 0, z - camera.position.z);
    const off = to.angleTo(ray);
    if (off >= least) continue;
    least = off;
    yaw = Math.atan2(x - player.x, z - player.z);
  }
  return yaw;
}

function groundAlong(from: THREE.Vector3, ray: THREE.Vector3, land: Land): number {
  let before = 0;
  for (let t = 2; t < RIFLE.range; t += 2 + t * 0.03) {
    const above = from.y + ray.y * t - groundHeight(land, from.x + ray.x * t, from.z + ray.z * t);
    if (above < 0) return (before + t) / 2;
    before = t;
  }
  return RIFLE.range;
}
