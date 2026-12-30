import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AnimatedModel } from './animated-model.ts';
import { getPart } from './assets.ts';
import { Debris } from './debris.ts';
import type { Spot, WoundLooks } from './hits.ts';
import { Particles } from './particles.ts';
import { Stains } from './stains.ts';

/*
 * Everything disgusting, for people from tools/blender/human.py and whoever has the same bones. It
 * is only decoration: each player sees the pieces land in slightly different places.
 */

export type Fluid = readonly string[];
export const BLOOD: Fluid = ['#c4120c', '#a80d0a', '#d92a1c'];
const PHLEGM: Fluid = ['#b7c94a', '#d3dc8a', '#8fa82c'];

/** When it comes out, and when a cough barks, as parts of the clips in tools/blender/motions.py. */
const HEAVES = [0.29, 0.5, 0.68];
const BARKS = [0.2, 0.36, 0.54, 0.7];
const BURSTS = [0.25, 0.42, 0.6, 0.76];

/** How thick a body is where its parts come off, in metres. */
const THICKNESS: Readonly<Record<string, number>> = {
  ...{ head: 0.075, spine: 0.13, arm_L: 0.065, arm_R: 0.065, fore_L: 0.05, fore_R: 0.05 },
  ...{ leg_L: 0.085, leg_R: 0.085, shin_L: 0.065, shin_R: 0.065 },
};
/** What a bullet leaves behind, in metres. */
const HOLE = { radius: 0.085, depth: 0.03, color: '#4a0303' };
const LIMBS = ['arm_L', 'leg_R', 'fore_R', 'shin_L', 'head', 'arm_R', 'leg_L'] as const;

export interface Wounds {
  /** Bones that come off in one piece. */
  off: readonly string[];
  /** The head bursts, instead of coming off. */
  pops?: boolean;
  /** Nothing is left standing: 1 is as high as before. */
  flat?: number;
  /** Names of parts from tools/blender/innards.py. */
  spills?: readonly string[];
}

/** What a head and a belly are full of. */
export const HEAD = ['eyeball', 'eyeball', 'brain', 'tooth', 'tooth', 'tooth', 'chunk'];
export const GUTS = [
  ...['guts', 'guts', 'gut_rope', 'gut_rope', 'gut_rope', 'heart'],
  ...['chunk', 'chunk', 'chunk'],
];
export const pick = <T>(from: readonly T[], id: number): T => from[id % from.length] as T;
const any = <T>(from: readonly T[]): T => pick(from, Math.floor(Math.random() * from.length));

/** Hands and feet do not come off alone. */
const jointOf = (part: string): string =>
  part.replace(/^hand/, 'fore').replace(/^foot/, 'shin').replace(/^toe/, 'leg');

/** What a deadly shot does, depending on the bone that it hit. The same `id` always gets the same. */
export function shotWounds(part: string, id: number): Wounds {
  if (part === 'neck') return { off: ['head'], spills: ['tooth', 'tooth', 'chunk'] };
  if (/^(head|jaw|eyes|lids)$/.test(part)) return { off: [], pops: true, spills: HEAD };
  if (/^(arm|fore|hand|leg|shin|foot|toe)_/.test(part)) {
    return { off: [jointOf(part)], spills: ['chunk', 'chunk', 'bone'] };
  }
  return {
    off: [],
    spills:
      id % 2 ? ['guts', 'gut_rope', 'gut_rope', 'chunk'] : ['heart', 'ribs', 'chunk', 'chunk'],
  };
}

/** Whoever got under something heavy. */
export const TRAMPLED: Wounds = {
  ...{ off: ['arm_R', 'leg_L', 'head'], flat: 0.3 },
  spills: [...GUTS, 'eyeball', 'eyeball', 'ribs', 'bone', 'brain'],
};

/** For bodies that are not those of people: how thick a part is, and how far its joint leans forward. */
export interface Joint {
  thick: number;
  lean: number;
}

interface Fountain {
  /** Sprays along its own upward direction. */
  from: THREE.Object3D;
  left: number;
  lasts: number;
  power: number;
}

interface Place {
  x: number;
  z: number;
}

/** A place that people walk around. */
interface Stink extends Place {
  left: number;
}
const STINKS_FOR = 25;

export type GoreSound = 'splat' | 'crunch' | 'gush' | 'squelch' | 'bite' | 'retch';

export interface GoreOptions {
  /** A file from tools/blender/innards.py. */
  parts: Pick<GLTF, 'scene'>;
  heightAt: (x: number, z: number) => number;
  play: (sound: GoreSound, at: THREE.Vector3Like, volume: number) => void;
  /** Those of somebody who is not from here. */
  blood?: Fluid;
  hole?: string;
  /** How thick limbs are, compared to those of people. */
  build?: number;
  /** How much there can be at once, compared to a lot. */
  capacity?: number;
}

export class Gore {
  readonly object = new THREE.Group();
  readonly #parts: GoreOptions['parts'];
  readonly #blood: Fluid;
  readonly #hole: WoundLooks;
  readonly #build: number;
  readonly #heightAt: GoreOptions['heightAt'];
  readonly #play: GoreOptions['play'];
  readonly #drops: Particles;
  readonly #fumes = new Particles(300, 'smoke');
  readonly #debris: Debris;
  readonly #stains: Stains;
  #fountains: Fountain[] = [];
  #stinks: Stink[] = [];

  constructor({ parts, heightAt, play, ...options }: GoreOptions) {
    const { blood = BLOOD, hole = HOLE.color, build = 1, capacity = 1 } = options;
    this.#parts = parts;
    this.#play = play;
    this.#blood = blood;
    this.#hole = { ...HOLE, color: hole };
    this.#build = build;
    this.#heightAt = heightAt;
    this.#stains = new Stains(heightAt, Math.round(1200 * capacity));
    const land = ({ name, position }: THREE.Object3D, speed: number) => {
      const { x, z } = position;
      const clean = name === 'carrot' || name === 'tooth';
      if (!clean) {
        this.#stains.add({ x, z, radius: 0.2 + Math.random() * 0.3, color: any(blood) });
      }
      this.#play('splat', position, Math.min(0.7, speed * (clean ? 0.03 : 0.1)));
    };
    this.#debris = new Debris(heightAt, Math.round(110 * capacity), land);
    this.#drops = new Particles(Math.round(2600 * capacity), 'drops', {
      heightAt,
      land: (at, size, color) => {
        // Not every drop, or they would push the big puddles out.
        if (Math.random() > 0.09) return;
        this.#stains.add({ x: at.x, z: at.z, radius: size * (1.5 + Math.random() * 2.5), color });
      },
    });
    this.object.add(this.#stains.object, this.#debris.object, this.#drops.object);
    this.object.add(this.#fumes.object);
  }

  /** `darkness` goes from 0, for daylight, to 1. */
  update(delta: number, darkness = 0): void {
    this.#drops.brightness = this.#fumes.brightness = 1 - 0.75 * darkness;
    this.#stinks = this.#stinks.filter((stink) => {
      stink.left -= delta;
      this.#reek(stink, delta);
      return stink.left > 0;
    });
    this.#fumes.update(delta);
    this.#fountains = this.#fountains.filter((fountain) => {
      fountain.left -= delta;
      this.#spurt(fountain, delta);
      return fountain.left > 0;
    });
    this.#debris.update(delta);
    this.#drops.update(delta);
    this.#stains.update(delta);
  }

  /** Starts again on clean ground. */
  clear(): void {
    this.#fountains = [];
    this.#stinks = [];
    this.#debris.clear();
    this.#stains.clear();
  }

  // ---- Blood ----

  /** A hit: everything flies away from `from`, if that is known. */
  bleed(at: THREE.Vector3Like, amount = 1, from?: Place): void {
    const drift = { x: 0, y: 1.6, z: 0 };
    if (from) {
      const away = Math.hypot(at.x - from.x, at.z - from.z) || 1;
      drift.x = ((at.x - from.x) / away) * 3.2;
      drift.z = ((at.z - from.z) / away) * 3.2;
    }
    for (const color of this.#blood) {
      this.#drops.burst({
        ...{ at, color, drift, count: Math.round(24 * amount), size: 0.1, life: 3 },
        ...{ speed: 3.2, gravity: 11, spread: 0.12 },
      });
    }
    this.#stains.add({ x: at.x, z: at.z, radius: 0.3 + amount * 0.25, color: any(this.#blood) });
  }

  /** A bullet goes in: a hole that stays, and bleeds for a while. False if there is no such part. */
  shoot(model: AnimatedModel, spot: Spot): boolean {
    const opening = this.scar(model, spot);
    if (!opening) return false;
    const at = opening.getWorldPosition(new THREE.Vector3());
    const out = new THREE.Vector3(0, 1, 0).transformDirection(opening.matrixWorld);
    for (const color of this.#blood) {
      this.#drops.burst({
        ...{ at, color, count: 26, size: 0.08, life: 3, speed: 1.5, gravity: 11, spread: 0.04 },
        drift: { x: out.x * 3.5, y: out.y * 3.5 + 1, z: out.z * 3.5 },
      });
    }
    this.throwBits(['chunk'], at, 2.5);
    this.#stains.add({ x: at.x, z: at.z, radius: 0.4, color: any(this.#blood) });
    this.#fountains.push({ from: opening, left: 4, lasts: 4, power: 2.4 });
    this.#play('splat', at, 0.6);
    return true;
  }

  /** Only the hole. */
  scar(model: AnimatedModel, spot: Spot): THREE.Object3D | undefined {
    return model.wound(spot, this.#hole);
  }

  #spurt({ from, left, lasts, power }: Fountain, delta: number): void {
    const at = from.getWorldPosition(new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0);
    up.applyQuaternion(from.getWorldQuaternion(new THREE.Quaternion()));
    const fading = left / lasts;
    // The heart still beats.
    const beat = 0.35 + 0.65 * Math.max(0, Math.sin(left * 15));
    const speed = power * (0.35 + 0.65 * fading) * beat;
    this.#drops.burst({
      ...{ at, color: any(this.#blood), count: amountIn(delta, 260 * beat), size: 0.1, life: 4 },
      drift: { x: up.x * speed, y: up.y * speed + 0.8, z: up.z * speed },
      ...{ speed: 0.45, gravity: 11, spread: 0.03 },
    });
  }

  /** Bits of a body, by their names in tools/blender/innards.py. */
  throwBits(names: readonly string[], at: THREE.Vector3, speed: number): void {
    for (const name of names) {
      const bit = this.#part(name);
      bit.position.copy(at);
      bit.scale.setScalar(1.45);
      bit.quaternion.random();
      const angle = Math.random() * 2 * Math.PI;
      const out = speed * (0.3 + Math.random() * 0.7);
      const up = 2.5 + Math.random() * speed;
      this.#debris.add(bit, { x: Math.sin(angle) * out, y: up, z: Math.cos(angle) * out }, 14);
    }
  }

  /** Many bits share a geometry, which outlives them. A hundred shadows of them would take long. */
  #part(name: string): THREE.Object3D {
    const part = getPart(this.#parts as GLTF, name).clone();
    part.position.set(0, 0, 0);
    part.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.userData.shared = true;
    });
    return part;
  }

  // ---- Bodies ----

  /** The same as `maim` for somebody who was dead before we came: without the show. */
  settle(model: AnimatedModel, { off, pops, flat }: Wounds): void {
    if (flat) model.object.scale.y = flat;
    for (const bone of pops ? [...off, 'head'] : off) this.#cut(model, bone)?.geometry.dispose();
  }

  /** Somebody comes apart. */
  maim(model: AnimatedModel, { off, pops, flat, spills = [] }: Wounds): void {
    const at = middleOf(model);
    this.bleed(at, 2.5);
    if (flat) model.object.scale.y = flat;
    for (const bone of off) this.takeOff(model, bone, 5.5);
    if (pops) this.#pop(model);
    const from = pops ? model.part('neck').getWorldPosition(new THREE.Vector3()) : at;
    this.throwBits(spills, from, 4.5);
    this.#puddle(at, 1.5, any(this.#blood), 6);
    this.#play('crunch', at, 0.9);
    this.#play('gush', at, 0.8);
  }

  /** A part flies off, and both ends spray. */
  takeOff(model: AnimatedModel, bone: string, speed: number, joint?: Joint): void {
    const piece = this.#cut(model, bone, joint);
    if (!piece) return;
    const angle = Math.random() * 2 * Math.PI;
    const out = speed * (0.4 + Math.random() * 0.6);
    const up = 3 + Math.random() * speed * 0.8;
    this.#debris.add(piece, { x: Math.sin(angle) * out, y: up, z: Math.cos(angle) * out }, 11);
    const stump = piece.children[0];
    if (stump) this.#fountains.push({ from: stump, left: 2.5, lasts: 2.5, power: 3 });
  }

  /** Cuts a part off. Both sides get to show what is inside. */
  #cut(model: AnimatedModel, name: string, joint?: Joint): THREE.Mesh | undefined {
    const bone = model.part(name);
    const pose = bone.getWorldQuaternion(new THREE.Quaternion());
    const piece = model.sever(name);
    if (!piece) return undefined;
    const thick = joint?.thick ?? (THICKNESS[name] ?? 0.11) * this.#build;
    const upwards = name === 'head' || name === 'spine';
    const flip = new THREE.Quaternion(1, 0, 0, 0);
    const near = this.#part('stump');
    near.scale.setScalar(thick);
    near.position.copy(bone.position);
    if (!upwards) near.quaternion.copy(flip);
    else if (joint) near.rotation.x = joint.lean;
    bone.parent?.add(near);
    this.#fountains.push({ from: near, left: 7, lasts: 7, power: name === 'head' ? 7.5 : 5 });
    const far = this.#part('stump');
    far.scale.setScalar(thick);
    far.quaternion.copy(pose);
    if (upwards && joint) far.rotateX(joint.lean);
    if (upwards) far.quaternion.multiply(flip);
    piece.add(far);
    return piece;
  }

  #pop(model: AnimatedModel): void {
    const at = model.part('head').getWorldPosition(new THREE.Vector3());
    const head = this.#cut(model, 'head');
    if (!head) return;
    head.geometry.dispose();
    at.y += 0.12;
    this.bleed(at, 3);
    this.#play('splat', at, 1);
  }

  // ---- Meals ----

  /** Called for as long as somebody eats somebody else. */
  feast(eater: AnimatedModel, body: AnimatedModel | undefined, delta: number): void {
    const mouth = mouthOf(eater);
    this.#drops.burst({
      ...{ at: mouth.at, color: any(this.#blood), count: amountIn(delta, 45), size: 0.06, life: 3 },
      ...{ speed: 1.7, gravity: 11, drift: { x: 0, y: 0.8, z: 0 } },
    });
    if (Math.random() < delta * 3) {
      this.throwBits([any(['chunk', 'chunk', 'gut_rope', 'bone', 'guts'])], mouth.at, 3);
      this.#play(any(['squelch', 'crunch', 'bite'] as const), mouth.at, 0.8);
    }
    if (body && Math.random() < delta * 1.6) this.takeOff(body, any(LIMBS), 4.5);
  }

  /** What is left when the meal is over. */
  devour(at: THREE.Vector3): void {
    this.bleed(at, 2);
    this.throwBits(['ribs', 'bone', 'bone', 'eyeball', 'chunk', 'gut_rope'], at, 3.5);
    this.#puddle(at, 1.7, any(this.#blood), 3);
  }

  knockTeeth(model: AnimatedModel): void {
    const { at } = mouthOf(model);
    this.bleed(at, 0.5);
    this.throwBits(['tooth', 'tooth', 'tooth'], at, 3);
  }

  // ---- Illness ----

  /**
   * For as long as the clip of the same name plays, which went on from `before` to `now`, from 0 to
   * 1. There are `lumps` in it.
   */
  vomit(
    model: AnimatedModel,
    colors: Fluid,
    lumps: readonly string[],
    before: number,
    now: number,
    delta: number,
  ): void {
    if (now < 0.25 || now > 0.84) return;
    const mouth = mouthOf(model);
    const force = Math.max(0.12, ...HEAVES.map((at) => Math.exp(-(((now - at) / 0.055) ** 2))));
    this.#pour(mouth, colors, force, 420, delta);
    for (const heave of HEAVES) {
      if (before >= heave || now < heave) continue;
      const lands = mouth.at.clone().addScaledVector(mouth.forward, 0.75);
      this.#puddle(lands, 0.55 + Math.random() * 0.4, any(colors), 1.6);
      for (const lump of lumps) this.#spit(lump, mouth, 2.6);
      this.#play('splat', mouth.at, 0.5);
    }
  }

  /** What dysentery is known for: the clip `squat`. */
  relieve(model: AnimatedModel, colors: Fluid, before: number, now: number, delta: number): void {
    if (now < 0.22 || now > 0.86) return;
    const hips = model.part('hips');
    hips.updateWorldMatrix(true, false);
    const at = hips.localToWorld(new THREE.Vector3(0, -0.04, -0.17));
    const forward = new THREE.Vector3(0, -0.75, -1).transformDirection(hips.matrixWorld);
    const force = Math.max(0.05, ...BURSTS.map((at) => Math.exp(-(((now - at) / 0.05) ** 2))));
    this.#pour({ at, forward }, colors, force, 460, delta);
    BURSTS.forEach((burst, i) => {
      if (before >= burst || now < burst) return;
      const lands = at.clone().addScaledVector(forward, 0.35);
      this.#puddle(lands, 0.45 + Math.random() * 0.35, any(colors), 1.2);
      if (i === 0) this.#stinks.push({ x: lands.x, z: lands.z, left: STINKS_FOR });
      this.#play('splat', at, 0.4);
    });
  }

  #reek({ x, z, left }: Stink, delta: number): void {
    const at = { x, y: this.#heightAt(x, z) + 0.15, z };
    this.#fumes.burst({
      ...{ at, color: '#a3b23a', count: amountIn(delta, (7 * left) / STINKS_FOR), size: 0.35 },
      ...{ life: 2.2, speed: 0.12, gravity: -0.15, spread: 0.35, drift: { x: 0.1, y: 0.35, z: 0 } },
    });
  }

  cough(model: AnimatedModel, before: number, now: number): void {
    BARKS.forEach((bark, i) => {
      if (before >= bark || now < bark) return;
      const { at, forward } = mouthOf(model);
      const drift = { x: forward.x * 4.2, y: forward.y * 4.2 + 1, z: forward.z * 4.2 };
      this.#drops.burst({
        ...{ at, color: any(PHLEGM), count: 14, size: 0.04, life: 3, drift },
        ...{ speed: 1.1, gravity: 8, spread: 0.03 },
      });
      if (i === BARKS.length - 1 && Math.random() < 0.25) {
        this.#spit('tooth', { at, forward }, 4);
      }
    });
  }

  /** The end of an illness that has not been treated. From both ends. */
  erupt(model: AnimatedModel, colors: Fluid): void {
    const at = middleOf(model);
    for (const color of colors) {
      this.#drops.burst({
        ...{ at, color, count: 90, size: 0.09, life: 4, speed: 2.4, gravity: 10, spread: 0.2 },
        drift: { x: 0, y: 4.5, z: 0 },
      });
    }
    this.throwBits(['carrot', 'carrot', 'carrot', 'carrot', 'guts'], at, 3);
    this.#puddle(at, 2, any(colors), 5);
    this.#stinks.push({ x: at.x, z: at.z, left: STINKS_FOR * 2 });
    this.#play('retch', at, 1);
    this.#play('splat', at, 1);
  }

  #pour(mouth: Mouth, colors: Fluid, force: number, rate: number, delta: number): void {
    const { at, forward } = mouth;
    const speed = 1.2 + force * 2.8;
    this.#drops.burst({
      ...{ at, color: any(colors), count: amountIn(delta, rate * force), size: 0.085, life: 4 },
      drift: { x: forward.x * speed, y: forward.y * speed, z: forward.z * speed },
      ...{ speed: 0.4, gravity: 10, spread: 0.035 },
    });
  }

  #spit(name: string, { at, forward }: Mouth, speed: number): void {
    const bit = this.#part(name);
    bit.position.copy(at);
    const vary = () => (Math.random() - 0.5) * 1.2;
    const { x, y, z } = forward;
    this.#debris.add(bit, { x: x * speed + vary(), y: y * speed + 0.6, z: z * speed + vary() }, 12);
  }

  #puddle({ x, z }: Place, radius: number, color: string, spreads: number): void {
    this.#stains.add({ x, z, radius, color, spreads });
  }
}

interface Mouth {
  at: THREE.Vector3;
  forward: THREE.Vector3;
}

function mouthOf(model: AnimatedModel): Mouth {
  const head = model.part('head');
  head.updateWorldMatrix(true, false);
  const at = head.localToWorld(new THREE.Vector3(0, 0.08, 0.17));
  const forward = new THREE.Vector3(0, -0.15, 1).transformDirection(head.matrixWorld);
  return { at, forward };
}

export function middleOf(model: AnimatedModel): THREE.Vector3 {
  const box = new THREE.Vector3();
  const { x, y, z } = model.object.position;
  const spine = model.object.getObjectByName('spine') ?? model.object.getObjectByName('body');
  return spine ? spine.getWorldPosition(box) : box.set(x, y + 0.3, z);
}

/** How many come in this frame, at so many per second. */
function amountIn(delta: number, rate: number): number {
  const exact = rate * Math.min(delta, 0.05);
  return Math.floor(exact) + Number(Math.random() < exact % 1);
}
