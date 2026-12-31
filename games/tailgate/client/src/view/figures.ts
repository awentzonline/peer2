import { AnimatedModel, getPart, retarget } from '@peer/engine';
import * as THREE from 'three';
import {
  type Alien,
  type Body,
  GREY,
  type Member,
  PLACES,
  SICKNESS,
  SPECIES,
  TRUCK,
  type Truck,
} from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';

type Person = ReturnType<typeof retarget>;
type Who = 'driver' | 'grey' | `cousin_${number}`;
const fitted = new WeakMap<GameAssets, Map<string, Person>>();

/** Somebody with the clips that everybody shares, even greys. */
export function createPerson(assets: GameAssets, who: Who): AnimatedModel {
  const known = fitted.get(assets) ?? new Map<string, Person>();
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
export const createEverybody = (assets: GameAssets): AnimatedModel[] =>
  (['driver', 'grey', ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `cousin_${i}` as const)] as const).map(
    (who) => createPerson(assets, who),
  );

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
const MUZZLES: Record<Member['weapon'], THREE.Vector3Like> = {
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
/** Venom makes heads this much bigger, before they burst. */
const SWELLING = 1.1;

/** One of the crew, on the back of a truck. */
export class CrewFigure {
  readonly model: AnimatedModel;
  readonly look: number;
  /** Stays upright, whatever the truck does. */
  readonly holder = new THREE.Group();
  /** How far the present illness has got, from 0 to 1, and how far it was a frame ago. */
  progress = { before: 0, now: 0 };
  readonly #weapon: THREE.Object3D;
  readonly weapon: Member['weapon'];
  readonly #index: number;
  #facing = RIGHT;
  #kicked = 9;
  #pain = 0;

  constructor(assets: GameAssets, { look, weapon }: Member, index: number) {
    this.model = createPerson(assets, `cousin_${look}`);
    this.look = look;
    this.weapon = weapon;
    this.#index = index;
    this.#weapon = createProp(assets, weapon);
    giveTo(this.model, this.#weapon);
    const place = PLACES[index] ?? PLACES[0];
    this.holder.position.set(place.x, TRUCK.bedFloor, place.z);
    this.holder.add(this.model.object);
  }

  /** Whether this is still the same person with the same gun. */
  isFor({ look, weapon }: Member): boolean {
    return this.look === look && this.weapon === weapon;
  }

  fired(): void {
    this.#kicked = 0;
  }

  hurt(): void {
    this.#pain = 1;
  }

  /** `truck` is what they stand on. */
  update(
    member: Member,
    { angle, yaw }: Pick<Truck, 'angle' | 'yaw'>,
    delta: number,
    time: number,
  ): void {
    const { model } = this;
    this.holder.rotation.z = -angle * 0.8;
    // Turning round takes a moment, and nobody does it for a target right above.
    const left = member.aim > Math.PI / 2 + (this.#facing > 0 ? 0.12 : -0.12);
    const wanted = left ? -RIGHT : RIGHT;
    this.#facing += (wanted - this.#facing) * Math.min(1, delta * 14);
    model.object.rotation.y = this.#facing + yaw - member.turn;
    this.#kicked += delta;

    const well = member.action === 'fine';
    model.tilt +=
      ((well ? this.#elevation(member.aim, left) : 0) - model.tilt) * Math.min(1, delta * 18);
    this.progress.before = this.progress.now;
    this.progress.now = 0;
    if (member.action === 'fine') {
      const { idle, shoot, lasts } = CLIPS[this.weapon];
      if (this.#kicked < lasts) model.pose(shoot, this.#kicked / lasts, 0.03);
      else model.play(idle, 1, 0.12);
    } else if (member.action !== 'dead') {
      this.progress.now = member.ticks / SICKNESS[member.action].ticks;
      if (this.progress.before > this.progress.now) this.progress.before = 0;
      model.pose(member.action, this.progress.now, 0.1);
    }
    this.#weapon.visible = member.action !== 'squat';
    model.update(delta);
    // Clips do not scale anything, so this stays.
    const pulse = member.venom > 50 ? Math.sin(time * 16) * 0.04 : 0;
    model.part('head').scale.setScalar(1 + (member.venom / 100) * SWELLING + pulse);
    model.tint(
      new THREE.Color('#ffffff').lerp(new THREE.Color('#b69cff'), Math.min(1, member.venom / 80)),
    );
    this.#pain = Math.max(0, this.#pain - delta * 4);
    model.glow('#ff2a10', this.#pain * 0.6);
  }

  /** The aim goes from the right over the top to the left. */
  #elevation(aim: number, left: boolean): number {
    return Math.max(-0.8, Math.min(1.35, left ? Math.PI - aim : aim));
  }

  muzzle(): THREE.Vector3 {
    this.model.object.updateWorldMatrix(true, true);
    return this.#weapon.localToWorld(new THREE.Vector3().copy(MUZZLES[this.weapon]));
  }

  get index(): number {
    return this.#index;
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
    this.#gun.visible = !dead && action !== 'eat';
    const speed = Math.abs(vx);
    const back = Math.sign(vx) === (right ? 1 : -1) ? 1 : -1;
    if (dead) model.pose('dead', Math.min(1, ticks / 28), 0.05);
    else if (action === 'eat') model.play('eat', 1.2);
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

/** Somebody who fell off a truck, for good. */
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
    const charging = action === 'aim' ? 1 : 0.35 + 0.3 * Math.sin(time * 6);
    this.#lamps.color
      .set(action === 'aim' ? '#d07aff' : '#8dff7a')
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
