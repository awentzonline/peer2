import type { AnimatedModel, BodyHit } from '@peer/engine';
import * as THREE from 'three';
import {
  bulletReach,
  type Entity,
  groundHeight,
  type Input,
  JOURNEY,
  type Land,
  NO_WOUND,
  PARTS,
  type Part,
  type Player,
  RIFLE,
  type World,
  type Wound,
} from '../../../rules/index.ts';

const MUZZLE_HEIGHT = 1.5;

export interface Aim extends Pick<Input, 'yaw' | 'pitch' | 'target' | 'wound'> {
  /** What is in the cross hairs. */
  on: Entity | undefined;
  /** Which way the flag in the cross hairs is from the player, if there is one. */
  flagYaw: number | undefined;
}

const KNOWN: ReadonlySet<string> = new Set(PARTS);

/** The models of everybody, by the ids of their entities. */
export type Bodies = ReadonlyMap<number, { model: Pick<AnimatedModel, 'hit'> }>;

/**
 * Animals and bandits count as hit when the cross hairs miss them by this much, in metres per metre
 * of distance: two or three pixels. For pioneers, only a real hit counts.
 */
const HELP = 0.0025;
/** Slopes are drawn a bit differently from how the rules see them, so feet may be in the ground. */
const SUNK = 0.5;

function isTarget(entity: Entity | undefined): boolean {
  if (entity?.kind === 'animal') return entity.mood !== 'dead';
  return (entity?.kind === 'bandit' || entity?.kind === 'pioneer') && entity.action !== 'dead';
}

/**
 * The camera is not where the rifle is. This finds out what the player looks at, down to the arm or
 * leg, and which way the rifle has to point to hit that.
 */
export function aimAt(
  camera: THREE.Camera,
  player: Player,
  world: World,
  land: Land,
  bodies: Bodies,
): Aim {
  const ray = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const from = camera.position;
  // Nothing between the camera and the player.
  const nearest = Math.hypot(from.x - player.x, from.z - player.z) * 0.9;
  const wagons = [...world.values()].filter((entity) => entity.kind === 'wagon');
  const start = ray.clone().multiplyScalar(nearest).add(from);
  const wall = nearest + bulletReach(land, wagons, start, ray, RIFLE.range);
  const ground = groundAlong(from, ray, land);

  const sight = new THREE.Ray(start, ray);
  let most = Math.min(wall, ground + SUNK) - nearest;
  let target = 0;
  let hit: BodyHit | undefined;
  const look = (slack: number) => {
    for (const [id, { model }] of bodies) {
      const entity = world.get(id);
      if (!entity || !('x' in entity) || !isTarget(entity)) continue;
      if (slack > 0 && entity.kind === 'pioneer') continue;
      const away = Math.hypot(entity.x - from.x, entity.z - from.z);
      const found = model.hit(sight, slack * away);
      if (!found || found.distance > most) continue;
      most = found.distance;
      target = id;
      hit = found;
    }
  };
  look(0);
  if (!hit) look(HELP);

  const point = hit?.point ?? ray.clone().multiplyScalar(Math.min(wall, ground)).add(from);
  const x = point.x - player.x;
  const y = point.y - player.y - MUZZLE_HEIGHT;
  const z = point.z - player.z;
  return {
    ...{ yaw: Math.atan2(x, z), pitch: Math.atan2(y, Math.hypot(x, z)), target },
    wound: hit ? woundAt(hit) : NO_WOUND,
    on: world.get(target),
    flagYaw: flagAlong(camera, player, world),
  };
}

function woundAt({ part, at: { x, y, z } }: BodyHit): Wound {
  const known = KNOWN.has(part);
  return known ? { part: part as Part, x, y, z } : NO_WOUND;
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
  const heightAt = (t: number) =>
    from.y + ray.y * t - groundHeight(land, from.x + ray.x * t, from.z + ray.z * t);
  let before = 0;
  for (let t = 2; t < RIFLE.range; t += 2 + t * 0.03) {
    const above = heightAt(t);
    if (above >= 0) {
      before = t;
      continue;
    }
    let after = t;
    for (let i = 0; i < 6; i++) {
      const middle = (before + after) / 2;
      if (heightAt(middle) < 0) after = middle;
      else before = middle;
    }
    return before;
  }
  return RIFLE.range;
}
