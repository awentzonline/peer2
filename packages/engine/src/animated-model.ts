import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import {
  type BodyHit,
  copyShares,
  hitSkin,
  type Spot,
  sharesOf,
  type WoundLooks,
  woundSkin,
} from './hits.ts';
import { finest, pickLevels } from './levels.ts';

export interface MoveOptions {
  /** With a waist, the two halves of the body can do different things. Without this, both do it. */
  half?: Half | undefined;
  /** For ways to walk that all start with the same foot: goes on from the same moment of the step. */
  inStep?: boolean;
}
type Half = 'upper' | 'lower';

/**
 * One character on the stage: a copy of a loaded model with its own pose and materials.
 * Clips either `play` by themselves, or follow the game's own clock through `pose`, which keeps
 * what is seen in step with what the rules say.
 *
 * With a `waist`, the bone where the upper body begins, legs can run while the arms aim. The upper
 * body then faces where its own clip wants it to, however the hips turn below it.
 */
export class AnimatedModel {
  readonly object: THREE.Object3D;
  readonly #mixer: THREE.AnimationMixer;
  readonly #actions = new Map<string, THREE.AnimationAction>();
  readonly #materials: (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[] = [];
  readonly #current: Partial<Record<Half, THREE.AnimationAction>> = {};
  #stepping = false;
  readonly #waist: Waist | undefined;
  /** Only a wounded model has a geometry of its own. */
  #ownGeometry: THREE.BufferGeometry | undefined;
  /** Turns the legs to the left, by this angle, below an upper body that stays as it is. */
  twist = 0;
  /** Lets the upper body look up, by this angle. */
  tilt = 0;

  constructor(model: Pick<GLTF, 'scene' | 'animations'>, { waist }: { waist?: string } = {}) {
    this.object = clone(model.scene);
    const copies = new Map<THREE.Material, THREE.Material>();
    this.object.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = true;
      if (child instanceof THREE.SkinnedMesh) child.boundingSphere = roomFor(child.geometry);
      const original: THREE.Material = child.material;
      const copy = copies.get(original) ?? original.clone();
      copies.set(original, copy);
      child.material = copy;
      pickLevels(child);
    });
    for (const copy of copies.values()) {
      const standard = copy instanceof THREE.MeshStandardMaterial;
      if (standard || copy instanceof THREE.MeshLambertMaterial) this.#materials.push(copy);
    }
    this.#mixer = new THREE.AnimationMixer(this.object);
    if (waist) this.#waist = new Waist(this.object, this.part(waist));
    for (const clip of model.animations) {
      const { lower, upper } = this.#waist ? halvesOf(clip, this.#waist) : { lower: clip };
      this.#actions.set(`lower ${clip.name}`, this.#mixer.clipAction(lower));
      if (upper) this.#actions.set(`upper ${clip.name}`, this.#mixer.clipAction(upper));
    }
  }

  /** Repeats a clip, `speed` times as fast as it was made. */
  play(clip: string, speed = 1, fadeSeconds = 0.15, options: MoveOptions = {}): void {
    for (const action of this.#switchTo(clip, fadeSeconds, options)) {
      action.paused = false;
      action.timeScale = speed;
    }
  }

  /** Shows one moment of a clip; `fraction` is from 0 to 1. */
  pose(clip: string, fraction: number, fadeSeconds = 0.06, half?: Half): void {
    for (const action of this.#switchTo(clip, fadeSeconds, { half })) {
      action.paused = true;
      // The very end of a repeating clip would show its start.
      action.time = THREE.MathUtils.clamp(fraction, 0, 0.999) * action.getClip().duration;
    }
  }

  update(delta: number): void {
    this.#mixer.update(delta);
    this.#waist?.turn(this.twist, this.tilt);
  }

  /** Lets the whole model glow, for example for a moment when it is hit. */
  glow(color: THREE.ColorRepresentation, intensity: number): void {
    for (const material of this.#materials) {
      material.emissive.set(color);
      material.emissiveIntensity = intensity;
    }
  }

  tint(color: THREE.ColorRepresentation): void {
    for (const material of this.#materials) material.color.set(color);
  }

  /** A bone or part to attach something to, or to follow. */
  part(name: string): THREE.Object3D {
    const part = this.object.getObjectByName(name);
    if (!part) throw new Error(`The model has no part "${name}"`);
    return part;
  }

  /**
   * Takes off a bone and everything that hangs on it. Returns that as a mesh of its own, in its
   * present pose, with the joint as its origin; `undefined` if it was gone already. For a clean cut
   * the skins of the two sides should be separate and end inside each other. Clips must not scale
   * the bone, or it grows back. Disposing of the geometry of the piece frees its material, too.
   */
  sever(name: string): THREE.Mesh | undefined {
    const bone = this.part(name);
    if (bone.scale.x < 0.01) return undefined;
    const skin = this.#skin();
    if (!skin) return undefined;
    this.object.updateMatrixWorld(true);
    const piece = cutOut(skin, bone);
    bone.scale.setScalar(0.001);
    return piece;
  }

  /** Where a ray meets this model as it was last drawn: see `hitSkin`. */
  hit(ray: THREE.Ray, slack = 0): BodyHit | undefined {
    const skin = this.#skin();
    return skin && hitSkin(skin, ray, slack);
  }

  /** Does ahead of time what the first `hit` on a model of this kind would have to do. */
  prepareHits(): void {
    const skin = this.#skin();
    if (skin) sharesOf(skin.geometry);
  }

  /**
   * Leaves a wound where something has hit. Returns something at the wound, which moves with the
   * body and whose y axis points out of it; `undefined` if there is no such part.
   */
  wound(spot: Spot, looks: WoundLooks): THREE.Object3D | undefined {
    const skin = this.#skin();
    if (!skin?.skeleton.bones.some(({ name }) => name === spot.part)) return undefined;
    if (!this.#ownGeometry) {
      this.#ownGeometry = skin.geometry.clone();
      copyShares(skin.geometry, this.#ownGeometry);
      skin.geometry = this.#ownGeometry;
      pickLevels(skin);
    }
    const place = woundSkin(skin, spot, looks);
    if (!place) return undefined;
    const opening = new THREE.Object3D();
    opening.position.copy(place.at);
    opening.quaternion.setFromUnitVectors(UP, place.out);
    this.part(spot.part).add(opening);
    opening.updateWorldMatrix(true, false);
    return opening;
  }

  #skin(): THREE.SkinnedMesh | undefined {
    let skin: THREE.SkinnedMesh | undefined;
    this.object.traverse((child) => {
      if (child instanceof THREE.SkinnedMesh) skin ??= child;
    });
    return skin;
  }

  dispose(): void {
    this.#ownGeometry?.dispose();
    this.#mixer.stopAllAction();
    this.object.removeFromParent();
    for (const material of this.#materials) material.dispose();
    this.object.traverse((child) => {
      if (child instanceof THREE.SkinnedMesh) child.skeleton.dispose();
    });
  }

  #switchTo(clip: string, fadeSeconds: number, options: MoveOptions): THREE.AnimationAction[] {
    const { half, inStep = false } = options;
    const halves: Half[] = this.#waist ? (half ? [half] : ['lower', 'upper']) : ['lower'];
    return halves.map((one) => {
      const next = this.#actions.get(`${one} ${clip}`);
      if (!next) {
        const known = [...this.#actions.keys()].filter((name) => name.startsWith(one));
        throw new Error(`No clip "${clip}", only: ${known.join(', ')}`);
      }
      const current = this.#current[one];
      const legs = this.#current.lower;
      const moment = inStep && this.#stepping && legs ? legs.time / legs.getClip().duration : 0;
      if (one === 'lower') this.#stepping = inStep;
      if (next === current) return next;
      next.reset().play();
      next.time = moment * next.getClip().duration;
      if (current) {
        next.setEffectiveWeight(1);
        current.crossFadeTo(next, fadeSeconds, false);
      }
      this.#current[one] = next;
      return next;
    });
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const ACROSS = new THREE.Vector3(1, 0, 0);

/** Where the upper body meets the lower one. */
class Waist {
  readonly bone: THREE.Object3D;
  /** The bones from the first one down to the waist, which belong to the lower body. */
  readonly above: THREE.Object3D[] = [];
  /** Clips turn this in place of the waist: how that is turned in the end, whatever the hips do. */
  readonly wish = new THREE.Object3D();
  readonly #ground: THREE.Object3D;
  readonly #rest: THREE.Quaternion;
  readonly #turn = new THREE.Quaternion();
  readonly #lift = new THREE.Quaternion();

  constructor(object: THREE.Object3D, bone: THREE.Object3D) {
    this.bone = bone;
    let ground = bone.parent;
    for (; ground instanceof THREE.Bone; ground = ground.parent) this.above.unshift(ground);
    this.#ground = ground ?? object;
    this.#rest = this.#ground.quaternion.clone();
    this.wish.name = `${bone.name}_wish`;
    object.add(this.wish);
  }

  turn(twist: number, tilt: number): void {
    this.#turn.setFromAxisAngle(UP, twist);
    this.#ground.quaternion.copy(this.#rest).multiply(this.#turn);
    for (const bone of this.above) this.#turn.multiply(bone.quaternion);
    this.#lift.setFromAxisAngle(ACROSS, -tilt);
    this.bone.quaternion
      .copy(this.#turn)
      .invert()
      .multiply(this.#lift)
      .multiply(this.wish.quaternion);
  }
}

const split = new WeakMap<THREE.AnimationClip, Record<Half, THREE.AnimationClip>>();

/** One clip for the legs and one for what is above the waist. All models of a kind share them. */
function halvesOf(clip: THREE.AnimationClip, waist: Waist): Record<Half, THREE.AnimationClip> {
  const known = split.get(clip);
  if (known) return known;
  const names = new Set<string>();
  waist.bone.traverse(({ name }) => void names.add(name));
  const isUpper = ({ name }: THREE.KeyframeTrack) => names.has(name.split('.')[0] ?? '');
  const own = `${waist.bone.name}.quaternion`;
  const chain = [...waist.above, waist.bone].map((bone) => {
    const track = clip.tracks.find(({ name }) => name === `${bone.name}.quaternion`);
    if (!track) return { times: [0], at: () => bone.quaternion };
    const curve = new THREE.QuaternionLinearInterpolant(track.times, track.values, 4);
    const at = (time: number) => new THREE.Quaternion().fromArray(curve.evaluate(time));
    return { times: [...track.times], at };
  });
  const times = [...new Set(chain.flatMap((bone) => bone.times))].sort((a, b) => a - b);
  const turns = times.flatMap((time) => {
    const total = new THREE.Quaternion();
    for (const bone of chain) total.multiply(bone.at(time));
    return total.toArray();
  });
  const wish = new THREE.QuaternionKeyframeTrack(`${waist.wish.name}.quaternion`, times, turns);
  const make = (tracks: THREE.KeyframeTrack[]) =>
    new THREE.AnimationClip(clip.name, clip.duration, tracks);
  const halves = {
    lower: make(clip.tracks.filter((track) => !isUpper(track))),
    upper: make([...clip.tracks.filter((track) => isUpper(track) && track.name !== own), wish]),
  };
  split.set(clip, halves);
  return halves;
}

const rooms = new WeakMap<THREE.BufferGeometry, THREE.Sphere>();

/**
 * Where a model can be in any pose, to skip those that nobody sees. By itself three.js would only
 * use the pose that it finds at first.
 */
function roomFor(geometry: THREE.BufferGeometry): THREE.Sphere {
  let room = rooms.get(geometry);
  if (!room) {
    geometry.computeBoundingSphere();
    room = geometry.boundingSphere?.clone() ?? new THREE.Sphere(undefined, Infinity);
    room.radius *= 2;
    rooms.set(geometry, room);
  }
  return room;
}

/** A copy of the triangles that follow `bone` or its children, frozen in their pose. */
export function cutOut(skin: THREE.SkinnedMesh, bone: THREE.Object3D): THREE.Mesh {
  const { geometry, skeleton } = skin;
  const taken = new Set<number>();
  bone.traverse((child) => {
    const index = skeleton.bones.indexOf(child as THREE.Bone);
    if (index >= 0) taken.add(index);
  });
  const joints = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const colors = geometry.getAttribute('color');
  const places = geometry.getAttribute('uv');
  const follows = Array.from({ length: joints.count }, (_, vertex) => {
    let share = 0;
    for (let i = 0; i < 4; i++) {
      if (taken.has(joints.getComponent(vertex, i))) share += weights.getComponent(vertex, i);
    }
    return share > 0.45;
  });
  const origin = bone.getWorldPosition(new THREE.Vector3());
  const at = new THREE.Vector3();
  const positions: number[] = [];
  const shades: number[] = [];
  const spots: number[] = [];
  const copies = new Map<number, number>();
  const index: number[] = [];
  const copy = (vertex: number) => {
    const known = copies.get(vertex);
    if (known !== undefined) return known;
    skin.getVertexPosition(vertex, at).applyMatrix4(skin.matrixWorld).sub(origin);
    positions.push(at.x, at.y, at.z);
    if (colors) shades.push(colors.getX(vertex), colors.getY(vertex), colors.getZ(vertex));
    if (places) spots.push(places.getX(vertex), places.getY(vertex));
    copies.set(vertex, copies.size);
    return copies.size - 1;
  };
  const corners = geometry.getIndex();
  const { start, count } = finest(geometry);
  for (let i = start; i < start + count; i += 3) {
    const a = corners?.getX(i) ?? i;
    const b = corners?.getX(i + 1) ?? i + 1;
    const c = corners?.getX(i + 2) ?? i + 2;
    if (follows[a] && follows[b] && follows[c]) index.push(copy(a), copy(b), copy(c));
  }
  const cut = new THREE.BufferGeometry();
  cut.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (colors) cut.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  if (places) cut.setAttribute('uv', new THREE.Float32BufferAttribute(spots, 2));
  cut.setIndex(index);
  cut.computeVertexNormals();
  // Its own, as three.js looks for another shader whenever a material changes between meshes with
  // and without bones.
  const material = (skin.material as THREE.Material).clone();
  if (material instanceof THREE.MeshLambertMaterial) material.emissive.set('#000000');
  if (material instanceof THREE.MeshStandardMaterial) material.emissive.set('#000000');
  cut.addEventListener('dispose', () => material.dispose());
  const piece = new THREE.Mesh(cut, material);
  piece.position.copy(origin);
  piece.castShadow = true;
  return piece;
}
