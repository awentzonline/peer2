import * as THREE from 'three';
import { finest } from './levels.ts';

/*
 * Where a ray meets a skinned model, in the pose in which it is drawn. Each triangle is tested as if
 * it followed only the bone that moves it most: then the ray can be turned into the rest pose of the
 * model, once per bone, and no point has to be moved.
 */

/** A place on a model, that stays where it is on the body in any pose. */
export interface Spot {
  /** The name of a bone. */
  part: string;
  /** As this bone sees it. */
  at: THREE.Vector3;
}

export interface BodyHit extends Spot {
  /** From where the ray starts. */
  distance: number;
  /** In the world. */
  point: THREE.Vector3;
}

export interface WoundLooks {
  radius: number;
  /** How far the middle is pushed in. */
  depth: number;
  color: THREE.ColorRepresentation;
}

/** What follows one bone, in the rest pose. */
interface Share {
  bone: number;
  box: THREE.Box3;
  /** Three points for each triangle. */
  corners: Uint32Array;
}

const known = new WeakMap<THREE.BufferGeometry, Share[]>();

/** Takes a few milliseconds for the first model with this geometry. */
export function sharesOf(geometry: THREE.BufferGeometry): Share[] {
  let shares = known.get(geometry);
  if (!shares) {
    shares = shareOut(geometry);
    known.set(geometry, shares);
  }
  return shares;
}

/** For a copy that only differs in where a few of its points are. Finding them again takes long. */
export function copyShares(from: THREE.BufferGeometry, to: THREE.BufferGeometry): void {
  known.set(to, sharesOf(from));
}

function shareOut(geometry: THREE.BufferGeometry): Share[] {
  const joints = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const positions = geometry.getAttribute('position');
  const leaders = Uint16Array.from({ length: joints.count }, (_, point) => {
    let best = 0;
    for (let i = 1; i < 4; i++) {
      if (weights.getComponent(point, i) > weights.getComponent(point, best)) best = i;
    }
    return joints.getComponent(point, best);
  });
  const index = geometry.getIndex();
  const { start, count } = finest(geometry);
  const lists = new Map<number, number[]>();
  for (let i = start; i + 2 < start + count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index?.getX(i + k) ?? i + k) as [number, number, number];
    const bone = (leaders[b] === leaders[c] ? leaders[b] : leaders[a]) ?? 0;
    const list = lists.get(bone);
    if (list) list.push(a, b, c);
    else lists.set(bone, [a, b, c]);
  }
  const at = new THREE.Vector3();
  return [...lists].map(([bone, list]) => {
    const box = new THREE.Box3();
    for (const point of list) box.expandByPoint(at.fromBufferAttribute(positions, point));
    return { bone, box, corners: Uint32Array.from(list) };
  });
}

/** From the rest pose of the skin to how a bone sees it. */
const toBone = ({ skeleton, bindMatrix }: THREE.SkinnedMesh, bone: number) =>
  new THREE.Matrix4().multiplyMatrices(
    skeleton.boneInverses[bone] ?? new THREE.Matrix4(),
    bindMatrix,
  );

/**
 * The first point of the skin on the ray. With `slack`, in metres, it is enough to come that close
 * to the box around what belongs to a bone.
 */
export function hitSkin(skin: THREE.SkinnedMesh, ray: THREE.Ray, slack = 0): BodyHit | undefined {
  const { geometry, skeleton, matrixWorld } = skin;
  const room = skin.boundingSphere?.clone().applyMatrix4(matrixWorld);
  if (room && !ray.intersectsSphere(room)) return undefined;
  const positions = geometry.getAttribute('position');
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const found = new THREE.Vector3();
  let first: BodyHit | undefined;
  for (const { bone: index, box, corners } of sharesOf(geometry)) {
    const bone = skeleton.bones[index];
    // Parts that have come off are tiny.
    if (!bone || bone.matrixWorld.getMaxScaleOnAxis() < 0.01) continue;
    const inBone = toBone(skin, index);
    const toWorld = bone.matrixWorld.clone().multiply(inBone);
    const local = ray.clone().applyMatrix4(toWorld.clone().invert());
    const around = slack > 0 ? box.clone().expandByScalar(slack) : box;
    if (!local.intersectBox(around, found) && !box.containsPoint(local.origin)) continue;
    const consider = (place: THREE.Vector3) => {
      const point = place.clone().applyMatrix4(toWorld);
      const distance = point.distanceTo(ray.origin);
      if (first && first.distance <= distance) return;
      first = { part: bone.name, at: place.clone().applyMatrix4(inBone), distance, point };
    };
    if (slack > 0) {
      consider(box.clampPoint(found, found));
      continue;
    }
    for (let i = 0; i < corners.length; i += 3) {
      a.fromBufferAttribute(positions, corners[i] ?? 0);
      b.fromBufferAttribute(positions, corners[i + 1] ?? 0);
      c.fromBufferAttribute(positions, corners[i + 2] ?? 0);
      if (local.intersectTriangle(a, b, c, false, found)) consider(found);
    }
  }
  return first;
}

/**
 * Pushes the skin in around a spot, and colours it. The geometry must not belong to others. Returns
 * the spot on the surface and which way is out, as the bone sees both, or nothing if there is no such part.
 */
export function woundSkin(
  skin: THREE.SkinnedMesh,
  { part, at }: Spot,
  { radius, depth, color }: WoundLooks,
): { at: THREE.Vector3; out: THREE.Vector3 } | undefined {
  const { geometry, skeleton } = skin;
  const bone = skeleton.bones.findIndex(({ name }) => name === part);
  const share = sharesOf(geometry).find((one) => one.bone === bone);
  if (!share) return undefined;
  const inBone = toBone(skin, bone);
  const wanted = at.clone().applyMatrix4(inBone.clone().invert());
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const colors = geometry.getAttribute('color');
  const place = new THREE.Vector3();
  let nearest = 0;
  let least = Infinity;
  for (const point of share.corners) {
    const away = place.fromBufferAttribute(positions, point).distanceToSquared(wanted);
    if (away >= least) continue;
    least = away;
    nearest = point;
  }
  const middle = new THREE.Vector3().fromBufferAttribute(positions, nearest);
  const out = new THREE.Vector3().fromBufferAttribute(normals, nearest).normalize();
  const paint = new THREE.Color(color);
  const shade = new THREE.Color();
  const facing = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    const away = place.fromBufferAttribute(positions, i).distanceTo(middle);
    if (away >= radius) continue;
    // Not on the other side of a thin arm.
    if (facing.fromBufferAttribute(normals, i).dot(out) < -0.3) continue;
    const share = 1 - away / radius;
    // Frayed at the edge.
    const fray = Math.abs(Math.sin(place.x * 611 + place.y * 797 + place.z * 503));
    if (colors) {
      shade.fromBufferAttribute(colors, i).lerp(paint, Math.min(1, share * (1.4 + fray * 1.6)));
      colors.setXYZ(i, shade.r, shade.g, shade.b);
    }
    const push = depth * Math.max(0, share * 2 - 1) ** 0.7;
    place.addScaledVector(out, -push);
    positions.setXYZ(i, place.x, place.y, place.z);
  }
  positions.needsUpdate = true;
  if (colors) colors.needsUpdate = true;
  return { at: middle.applyMatrix4(inBone), out: out.transformDirection(inBone) };
}
