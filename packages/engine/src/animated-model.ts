import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

/**
 * One character on the stage: a copy of a loaded model with its own pose and materials.
 * Clips either `play` by themselves, or follow the game's own clock through `pose`, which keeps
 * what is seen in step with what the rules say.
 */
export class AnimatedModel {
  readonly object: THREE.Object3D;
  readonly #mixer: THREE.AnimationMixer;
  readonly #actions = new Map<string, THREE.AnimationAction>();
  readonly #materials: (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[] = [];
  #current: THREE.AnimationAction | undefined;

  constructor(model: Pick<GLTF, 'scene' | 'animations'>) {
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
    });
    for (const copy of copies.values()) {
      const standard = copy instanceof THREE.MeshStandardMaterial;
      if (standard || copy instanceof THREE.MeshLambertMaterial) this.#materials.push(copy);
    }
    this.#mixer = new THREE.AnimationMixer(this.object);
    for (const clip of model.animations) {
      this.#actions.set(clip.name, this.#mixer.clipAction(clip));
    }
  }

  /** Repeats a clip, `speed` times as fast as it was made. */
  play(clip: string, speed = 1, fadeSeconds = 0.15): void {
    const action = this.#switchTo(clip, fadeSeconds);
    action.paused = false;
    action.timeScale = speed;
  }

  /** Shows one moment of a clip; `fraction` is from 0 to 1. */
  pose(clip: string, fraction: number, fadeSeconds = 0.06): void {
    const action = this.#switchTo(clip, fadeSeconds);
    action.paused = true;
    // The very end of a repeating clip would show its start.
    action.time = THREE.MathUtils.clamp(fraction, 0, 0.999) * action.getClip().duration;
  }

  update(delta: number): void {
    this.#mixer.update(delta);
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
    let skin: THREE.SkinnedMesh | undefined;
    this.object.traverse((child) => {
      if (child instanceof THREE.SkinnedMesh) skin ??= child;
    });
    if (!skin) return undefined;
    this.object.updateMatrixWorld(true);
    const piece = cutOut(skin, bone);
    bone.scale.setScalar(0.001);
    return piece;
  }

  dispose(): void {
    this.#mixer.stopAllAction();
    this.object.removeFromParent();
    for (const material of this.#materials) material.dispose();
    this.object.traverse((child) => {
      if (child instanceof THREE.SkinnedMesh) child.skeleton.dispose();
    });
  }

  #switchTo(clip: string, fadeSeconds: number): THREE.AnimationAction {
    const next = this.#actions.get(clip);
    if (!next) {
      throw new Error(`No clip "${clip}", only: ${[...this.#actions.keys()].join(', ')}`);
    }
    if (next === this.#current) return next;
    next.reset().play();
    if (this.#current) {
      next.setEffectiveWeight(1);
      this.#current.crossFadeTo(next, fadeSeconds, false);
    }
    this.#current = next;
    return next;
  }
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
function cutOut(skin: THREE.SkinnedMesh, bone: THREE.Object3D): THREE.Mesh {
  const { geometry, skeleton } = skin;
  const taken = new Set<number>();
  bone.traverse((child) => {
    const index = skeleton.bones.indexOf(child as THREE.Bone);
    if (index >= 0) taken.add(index);
  });
  const joints = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const colors = geometry.getAttribute('color');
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
  const copies = new Map<number, number>();
  const index: number[] = [];
  const copy = (vertex: number) => {
    const known = copies.get(vertex);
    if (known !== undefined) return known;
    skin.getVertexPosition(vertex, at).applyMatrix4(skin.matrixWorld).sub(origin);
    positions.push(at.x, at.y, at.z);
    if (colors) shades.push(colors.getX(vertex), colors.getY(vertex), colors.getZ(vertex));
    copies.set(vertex, copies.size);
    return copies.size - 1;
  };
  const corners = geometry.getIndex();
  const count = corners?.count ?? geometry.getAttribute('position').count;
  for (let i = 0; i < count; i += 3) {
    const a = corners?.getX(i) ?? i;
    const b = corners?.getX(i + 1) ?? i + 1;
    const c = corners?.getX(i + 2) ?? i + 2;
    if (follows[a] && follows[b] && follows[c]) index.push(copy(a), copy(b), copy(c));
  }
  const cut = new THREE.BufferGeometry();
  cut.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (colors) cut.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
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
