import { AnimatedModel, getPart, retarget } from '@peer/engine';
import * as THREE from 'three';
import {
  type Alien,
  BEAM,
  type Body,
  GREY,
  LOOKS,
  type Person,
  PLACES,
  SICKNESS,
  SPECIES,
  type Weapon,
} from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';

type Fitted = ReturnType<typeof retarget>;
type Who = 'grey' | `cousin_${number}`;
const fitted = new WeakMap<GameAssets, Map<string, Fitted>>();

/** Somebody with the clips that everybody shares, even greys. */
export function createPerson(assets: GameAssets, who: Who): AnimatedModel {
  const known = fitted.get(assets) ?? new Map<string, Fitted>();
  fitted.set(assets, known);
  let person = known.get(who);
  if (!person) {
    const model = assets[who as keyof GameAssets];
    if (!model || !('scene' in model)) throw new Error(`Nobody is called ${who}`);
    person = retarget(model, assets.moves, 'hips');
    known.set(who, person);
  }
  return new AnimatedModel(person, { waist: 'spine' });
}

/** One of each, as fitting the clips takes a moment, which should not be one in a fight. */
export const createEverybody = (assets: GameAssets): AnimatedModel[] => [
  createPerson(assets, 'grey'),
  ...Array.from({ length: LOOKS }, (_, look) => createPerson(assets, `cousin_${look}`)),
];

export function createProp(assets: GameAssets, name: string): THREE.Object3D {
  const prop = getPart(assets.props, name).clone();
  prop.position.set(0, 0, 0);
  prop.traverse((child) => {
    child.castShadow = child instanceof THREE.Mesh;
  });
  return prop;
}

/** Puts something from props.glb into the right hand, across the palm. */
function giveTo(model: AnimatedModel, prop: THREE.Object3D): void {
  prop.rotation.set(Math.PI / 2, Math.PI, 0);
  prop.position.y = -0.075;
  model.part('hand_R').add(prop);
}

const RIGHT = Math.PI / 2;
/** The end of a barrel, as the weapon sees it. */
const MUZZLES: Record<Weapon, THREE.Vector3Like> = {
  rifle: { x: 0, y: 1.06, z: 0 },
  shotgun: { x: 0, y: 0.84, z: 0 },
  launcher: { x: 0, y: 0.84, z: 0.13 },
  ak: { x: 0, y: 0.9, z: 0 },
  revolver: { x: 0, y: 0.52, z: 0.075 },
};
const CLIPS = {
  rifle: { idle: 'aim', shoot: 'shoot', lasts: 0.4 },
  shotgun: { idle: 'aim', shoot: 'shoot', lasts: 0.5 },
  launcher: { idle: 'bazooka', shoot: 'bazooka_shoot', lasts: 0.6 },
  ak: { idle: 'aim', shoot: 'shoot', lasts: 0.13 },
  revolver: { idle: 'pistol', shoot: 'pistol_shoot', lasts: 0.55 },
} as const;
/** The beam of a saucer makes heads this much bigger, before they burst. */
const SWELLING = 1.5;

/** Metres per second at the speed of the clip. */
const RUN = (2.6 * 30) / 18;
const WALK = 1.65;

/** Where somebody is attached: the world, or a truck. */
export interface Footing {
  parent: THREE.Object3D;
  /** How the truck is turned. */
  angle: number;
  yaw: number;
  flying: boolean;
}

/** Somebody alive, on foot, on the back of a truck or at the wheel. */
export class PersonFigure {
  readonly model: AnimatedModel;
  readonly look: number;
  readonly weapon: Weapon;
  /** Stays upright, whatever the truck does. */
  readonly holder = new THREE.Group();
  /** How far the present illness has got, from 0 to 1, and how far it was a frame ago. */
  progress = { before: 0, now: 0 };
  readonly #gun: THREE.Object3D;
  #facing = RIGHT;
  #backwards = false;
  #kicked = 9;
  #pain = 0;
  /** After getting on or off, they still are a bit where they were. */
  readonly #late = new THREE.Vector3();
  readonly #was = new THREE.Vector3();
  readonly #velocity = new THREE.Vector3();

  constructor(assets: GameAssets, { look, weapon }: Person) {
    this.model = createPerson(assets, `cousin_${look}`);
    this.look = look;
    this.weapon = weapon;
    this.#gun = createProp(assets, weapon);
    giveTo(this.model, this.#gun);
    this.holder.add(this.model.object);
  }

  /** Whether this is still the same person with the same gun. */
  isFor({ look, weapon }: Person): boolean {
    return this.look === look && this.weapon === weapon;
  }

  fired(): void {
    this.#kicked = 0;
  }

  hurt(): void {
    this.#pain = 1;
  }

  update(person: Person, footing: Footing, delta: number, time: number): void {
    const { model } = this;
    const riding = person.truck !== 0;
    const drives = riding && person.seat === 0;
    this.#stand(person, footing, delta);
    this.#kicked += delta;

    const well = person.action === 'fine';
    // Turning round takes a moment, and nobody does it for a target right above.
    const left = person.aim > Math.PI / 2 + (this.#facing > 0 ? 0.12 : -0.12);
    const wanted = !drives && left ? -RIGHT : RIGHT;
    this.#facing += (wanted - this.#facing) * Math.min(1, delta * 14);
    const turn = drives ? 0 : person.turn;
    model.object.rotation.y = this.#facing + footing.yaw - turn;

    const aims = well && !drives;
    const elevation = aims ? this.#elevation(person.aim, left) : 0;
    model.tilt += (elevation - model.tilt) * Math.min(1, delta * 18);
    this.#turnLegs(well && !riding, delta);
    this.progress.before = this.progress.now;
    this.progress.now = 0;
    if (person.action !== 'fine') {
      this.progress.now = person.ticks / SICKNESS[person.action].ticks;
      if (this.progress.before > this.progress.now) this.progress.before = 0;
      model.pose(person.action, this.progress.now, 0.1);
    } else if (drives) model.play(footing.flying ? 'holler' : 'drive');
    else if (!riding && person.vy > 1) model.play('panic', 1.4);
    else this.#move(riding);
    this.#gun.visible = person.action !== 'squat' && !drives;
    model.update(delta);
    // Clips do not scale anything, so this stays.
    const pressure = person.pressure / BEAM.bursts;
    const pulse = pressure * Math.sin(time * 60) * 0.12;
    model.part('head').scale.setScalar(1 + pressure * SWELLING + pulse);
    model.tint(new THREE.Color('#ffffff').lerp(new THREE.Color('#ff9cf0'), pressure));
    this.#pain = Math.max(0, this.#pain - delta * 4);
    model.glow('#ff2a10', this.#pain * 0.6);
  }

  /** Legs go where they run, whatever the arms aim at. Far to the back they rather run backwards. */
  #turnLegs(running: boolean, delta: number): void {
    const { model } = this;
    const { x, z } = this.#velocity;
    let turn = 0;
    this.#backwards = false;
    if (running && Math.hypot(x, z) > 0.35) {
      const away = Math.atan2(x, z) - model.object.rotation.y;
      turn = Math.atan2(Math.sin(away), Math.cos(away));
      this.#backwards = Math.abs(turn) > 1.8;
      if (this.#backwards) turn -= Math.sign(turn) * Math.PI;
    }
    model.twist += (turn - model.twist) * Math.min(1, delta * 12);
  }

  #move(riding: boolean): void {
    const { model } = this;
    const { x: vx, z: vz } = this.#velocity;
    const speed = Math.hypot(vx, vz);
    const back = this.#backwards ? -1 : 1;
    const gait = riding || speed < 0.35 ? 'idle' : speed < 2.4 ? 'walk' : 'run';
    const pace = { idle: 1, walk: (back * speed) / WALK, run: (back * speed) / RUN }[gait];
    const steps = { inStep: gait !== 'idle' };
    const { idle, shoot, lasts } = CLIPS[this.weapon];
    const legs = gait === 'idle' ? idle : gait;
    model.play(legs, pace, 0.15, { ...steps, half: 'lower' });
    if (this.#kicked < lasts) model.pose(shoot, this.#kicked / lasts, 0.03, 'upper');
    else model.play(idle, 1, 0.12, { half: 'upper' });
  }

  #stand(person: Person, { parent, angle }: Footing, delta: number): void {
    const { holder, model } = this;
    const changed = holder.parent !== parent;
    const isNew = !holder.parent;
    if (changed) parent.add(holder);
    const riding = person.truck !== 0;
    const { x, y, z } = riding ? (PLACES[person.seat] ?? PLACES[0]) : person;
    holder.position.set(x, y, z);
    holder.rotation.z = riding && person.seat !== 0 ? -angle * 0.8 : 0;
    holder.updateWorldMatrix(true, false);
    const at = holder.getWorldPosition(new THREE.Vector3());
    if (isNew) this.#was.copy(at);
    if (changed) this.#late.add(this.#was).sub(at);
    // Slips by the network look the same, but nobody crosses the county like that.
    if (this.#late.length() > 7) this.#late.set(0, 0, 0);
    if (delta > 0 && !changed) {
      const speed = at.clone().sub(this.#was).divideScalar(delta);
      if (speed.length() < 40) this.#velocity.lerp(speed, Math.min(1, delta * 12));
    }
    this.#was.copy(at);
    this.#late.multiplyScalar(Math.exp(-delta * 9));
    const hop = Math.min(0.5, this.#late.length() * 0.35);
    model.object.position.copy(
      holder.worldToLocal(at.add(this.#late).add(new THREE.Vector3(0, hop, 0))),
    );
  }

  /** The aim goes from the right over the top to the left. */
  #elevation(aim: number, left: boolean): number {
    return Math.max(-0.8, Math.min(1.35, left ? Math.PI - aim : aim));
  }

  muzzle(): THREE.Vector3 {
    this.model.object.updateWorldMatrix(true, true);
    return this.#gun.localToWorld(new THREE.Vector3().copy(MUZZLES[this.weapon]));
  }

  dispose(): void {
    this.model.dispose();
    this.holder.removeFromParent();
  }
}

/** How long steps are, in metres per second at the speed of the clip, for legs as short as theirs. */
const PACE = { walk: 1.2, run: 3.15 };

export class GreyFigure {
  readonly model: AnimatedModel;
  readonly #gun: THREE.Object3D;
  #turn: number;
  #z: number;
  /** How fast it goes across the road. */
  #aside = 0;
  #zapped = 9;
  #pain = 0;

  constructor(assets: GameAssets, alien: Alien, id: number) {
    this.model = createPerson(assets, 'grey');
    this.#gun = createProp(assets, 'raygun');
    this.#gun.scale.setScalar(0.95);
    giveTo(this.model, this.#gun);
    this.model.object.scale.setScalar(0.92 + ((id * 5) % 7) * 0.028);
    this.model.tint(new THREE.Color().setHSL(0.24 + ((id * 3) % 5) * 0.03, 0.35, 0.82));
    this.#turn = alien.right ? RIGHT : -RIGHT;
    this.#z = alien.z;
  }

  fired(): void {
    this.#zapped = 0;
  }

  hurt(): void {
    this.#pain = 1;
  }

  /** `facing` is whom it looks at, where that can be seen. */
  update(
    { x, y, z, vx, right, action, ticks }: Alien,
    facing: THREE.Vector3Like | undefined,
    delta: number,
  ): void {
    const { model } = this;
    const { object } = model;
    object.position.set(x, y, z);
    const dead = action === 'dead';
    const wanted = facing ? Math.atan2(facing.x - x, facing.z - z) : right ? RIGHT : -RIGHT;
    if (!dead) this.#turn += (wanted - this.#turn) * Math.min(1, delta * 12);
    object.rotation.y = this.#turn;
    this.#zapped += delta;
    this.#gun.visible = !dead && action !== 'eat' && action !== 'bite';
    const aside = delta > 0 ? Math.abs(z - this.#z) / delta : 0;
    this.#aside += (Math.min(4, aside) - this.#aside) * Math.min(1, delta * 10);
    this.#z = z;
    const speed = Math.hypot(vx, this.#aside);
    const back = Math.sign(vx) === (right ? 1 : -1) ? 1 : -1;
    if (dead) model.pose('dead', Math.min(1, ticks / 28), 0.05);
    else if (action === 'eat') model.play('eat', 1.2);
    else if (action === 'bite') model.pose('stab', Math.min(1, ticks / GREY.bite.ticks), 0.05);
    else if (action === 'leap') model.play('panic', 1.2);
    else if (this.#zapped < 0.35) model.pose('zap', this.#zapped / 0.35, 0.03);
    else if (action === 'aim') model.play('point');
    else if (speed > 2.2) model.play('run', (back * speed) / PACE.run);
    else if (speed > 0.3) model.play('walk', (back * speed) / PACE.walk);
    else model.play('idle');
    model.update(delta);
    this.#pain = Math.max(0, this.#pain - delta * 5);
    model.glow('#d8ff9a', this.#pain * 0.7);
  }

  dispose(): void {
    this.model.dispose();
  }
}

/** Somebody who is dead. */
export class BodyFigure {
  readonly model: AnimatedModel;
  readonly #turn: number;
  #lies = false;

  constructor(assets: GameAssets, { look }: Body, id: number) {
    this.model = createPerson(assets, `cousin_${look}`);
    this.#turn = id % 2 ? RIGHT * 0.8 : -RIGHT * 1.15;
  }

  update({ x, y, z, vx, vy, ticks, cause }: Body, ground: number, delta: number): void {
    const { model } = this;
    const { object } = model;
    this.#lies ||= y <= ground + 0.03 && ticks > 4;
    object.position.set(x, y, z);
    object.rotation.y = this.#turn;
    // Head over heels, until the ground is there.
    if (this.#lies) object.rotation.z *= Math.exp(-delta * 14);
    else object.rotation.z -= (Math.sign(vx) * 3 + vy * 0.2) * delta;
    // It is a long way down.
    if (cause === 'fall' && !this.#lies) model.play('panic', 1.6);
    else model.pose('dead', Math.min(1, ticks / 28), 0.05);
    model.update(delta);
  }

  dispose(): void {
    this.model.dispose();
  }
}

/** Flying saucers of either size. */
export class SaucerFigure {
  readonly object = new THREE.Group();
  readonly species: 'saucer' | 'mothership';
  readonly #spinning = new THREE.Group();
  readonly #pilot: THREE.Object3D;
  readonly #lamps: THREE.MeshBasicMaterial;
  readonly #hull: THREE.MeshLambertMaterial;
  #pain = 0;

  constructor(assets: GameAssets, species: 'saucer' | 'mothership') {
    this.species = species;
    const part = (name: string, material: THREE.Material) => {
      const copy = getPart(assets.aliens, name).clone();
      copy.position.set(0, 0, 0);
      copy.traverse((child) => {
        if (child instanceof THREE.Mesh) child.material = material;
      });
      return copy;
    };
    const paint = () =>
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.#hull = paint();
    this.#lamps = new THREE.MeshBasicMaterial({ color: '#8dff7a' });
    const hull = part(species, this.#hull);
    hull.traverse((child) => {
      child.castShadow = true;
    });
    const glass = new THREE.MeshLambertMaterial({
      color: '#8fe0c8',
      transparent: true,
      opacity: 0.35,
    });
    this.#pilot = part(`${species}_pilot`, this.#hull);
    this.#spinning.add(hull, part(`${species}_lights`, this.#lamps));
    this.object.add(this.#spinning, this.#pilot, part(`${species}_dome`, glass));
  }

  hurt(): void {
    this.#pain = 1;
  }

  update({ x, y, z, vx, vy, action, ticks, health }: Alien, delta: number, time: number): void {
    const { object } = this;
    object.position.set(x, y, z);
    const dead = action === 'dead';
    const shaky = 1 - health / SPECIES[this.species].health;
    object.rotation.set(
      0.16 + (dead ? ticks * 0.05 : 0.05 * Math.sin(time * 2.2)),
      0,
      -vx * 0.04 + shaky * 0.12 * Math.sin(time * 19) + (dead ? ticks * 0.09 : 0),
    );
    this.#spinning.rotation.y += delta * (dead ? 9 : 1.6);
    this.#pilot.rotation.y = Math.sin(time * 1.4) * 0.9 + vy * 0.05;
    const armed = action === 'aim' || action === 'beam';
    const charging = armed ? 1 : 0.35 + 0.3 * Math.sin(time * 6);
    this.#lamps.color
      .set(armed ? '#d07aff' : '#8dff7a')
      .multiplyScalar(dead ? 0.1 : 0.5 + charging);
    this.#pain = Math.max(0, this.#pain - delta * 6);
    this.#hull.emissive.set('#ffd9a0').multiplyScalar(this.#pain * 0.5);
  }

  dispose(): void {
    this.object.removeFromParent();
    this.#lamps.dispose();
    this.#hull.dispose();
  }
}

/** Whether a body is gone because somebody finished it. */
export const eatenEnough = ({ eaten }: Body): boolean => eaten >= GREY.mealTicks - 12;
