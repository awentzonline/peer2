import * as THREE from 'three';
import {
  type Entity,
  groundHeight,
  type Input,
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
  let distance = groundAlong(from, ray, land);
  const nearest = Math.hypot(from.x - player.x, from.z - player.z) * 0.9;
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
  return { yaw: Math.atan2(x, z), pitch: Math.atan2(y, Math.hypot(x, z)), target, on };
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
