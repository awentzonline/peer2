import { Debris, Particles, type Sounds, Trails, type View } from '@peer/engine';
import * as THREE from 'three';
import {
  type Car,
  carsOf,
  type Dents,
  ENGINE,
  groundHeight,
  isBurning,
  isOut,
  READY_TICKS,
  ROUND,
  type Round,
  TICK_RATE,
  type World,
} from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';
import { type Arena, buildArena } from './arena.ts';
import { CarCamera } from './cameras.ts';
import { CarModel, type Contact } from './car-model.ts';

export type SoundName =
  | 'engine'
  | 'skid'
  | 'crowd'
  | 'fire'
  | 'horn'
  | 'crash'
  | 'bump'
  | 'clank'
  | 'explosion'
  | 'land'
  | 'cheer'
  | 'beep'
  | 'go';

export interface Frame {
  world: World;
  playerId: number;
  lookBack: boolean;
  switchView: boolean;
}

/** Where sparks fly, in the coordinates of the car. */
const ZONE_CENTERS: Record<keyof Dents, THREE.Vector3> = {
  frontLeft: new THREE.Vector3(0.6, 0.1, 2),
  frontRight: new THREE.Vector3(-0.6, 0.1, 2),
  left: new THREE.Vector3(0.9, 0.1, 0),
  right: new THREE.Vector3(-0.9, 0.1, 0),
  rearLeft: new THREE.Vector3(0.6, 0.1, -2),
  rearRight: new THREE.Vector3(-0.6, 0.1, -2),
};
/** How long to stay with the own wreck before watching the others, in seconds. */
const MOURNING = 3;

/** Draws the game, and turns changes between frames into effects and sounds. */
export class GameView implements View {
  readonly scene = new THREE.Scene();
  readonly #view = new CarCamera();
  readonly camera = this.#view.camera;

  readonly #assets: GameAssets;
  readonly #sounds: Sounds<SoundName>;
  readonly #read: () => Frame;
  readonly #arena: Arena;
  /** By slot: a car stays the same when somebody else takes its wheel. */
  readonly #cars = new Map<number, { model: CarModel; last: Car }>();
  readonly #debris = new Debris(groundHeight);
  readonly #trails = new Trails('#1d130c');
  readonly #sparks = new Particles(500);
  readonly #smoke = new Particles(700, 'smoke');
  readonly #sun = new THREE.DirectionalLight('#ffe2b8', 3.2);
  #round: Round | undefined;
  #outFor = 0;

  constructor(assets: GameAssets, sounds: Sounds<SoundName>, read: () => Frame) {
    this.#assets = assets;
    this.#sounds = sounds;
    this.#read = read;
    this.#arena = buildArena(assets);
    this.scene.fog = new THREE.Fog('#e3c39c', 70, 260);
    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.set(2048, 2048);
    this.#sun.shadow.normalBias = 0.05;
    Object.assign(this.#sun.shadow.camera, {
      left: -30,
      right: 30,
      top: 30,
      bottom: -30,
      far: 110,
    });
    this.scene.add(
      ...[this.#arena.object, this.#debris.object, this.#trails.object],
      ...[this.#smoke.object, this.#sparks.object, this.#sun, this.#sun.target],
      new THREE.HemisphereLight('#c9dcf5', '#8a6a4a', 2.1),
    );
    this.camera.position.set(0, 14, 34);
    this.camera.lookAt(0, 0, 0);
  }

  update(delta: number, time: number): void {
    const { world, playerId, lookBack, switchView } = this.#read();
    if (switchView) this.#view.mode = this.#view.mode === 'chase' ? 'driver' : 'chase';
    const round = world.get(ROUND);
    if (round?.kind === 'round') this.#followRound(round);

    const cars = carsOf(world);
    const own = world.get(playerId);
    const watched = own?.kind === 'car' ? this.#choose(own, cars, delta) : undefined;
    const inside = watched === own && this.#view.mode === 'driver';
    for (const [, car] of cars) this.#updateCar(car, delta, car === watched, inside);

    const body = watched && this.#cars.get(watched.slot)?.model.object;
    if (watched && body) {
      const mode = this.#view.mode;
      if (!inside) this.#view.mode = 'chase'; // others are watched from outside
      this.#view.update(watched, body, lookBack, delta, time);
      this.#view.mode = mode;
      // Shadows are only drawn near the car.
      this.#sun.target.position.set(watched.x * 0.7, 0, watched.z * 0.7);
    } else {
      this.camera.position.set(Math.sin(time * 0.1) * 34, 13, Math.cos(time * 0.1) * 34);
      this.camera.lookAt(0, 0, 0);
    }
    this.#sun.position.copy(this.#sun.target.position).add({ x: 28, y: 42, z: 18 });

    this.#debris.update(delta);
    this.#sparks.update(delta);
    this.#smoke.update(delta);
    this.#arena.update(delta, time);
    this.#sounds.loop('crowd', { volume: 0.05 + this.#arena.excitement * 0.35 });
  }

  /** The own car; some time after it is out, the best one that still drives. */
  #choose(own: Car, cars: readonly [number, Car][], delta: number): Car {
    this.#outFor = isOut(own) ? this.#outFor + delta : 0;
    if (this.#outFor < MOURNING) return own;
    const running = cars.map(([, car]) => car).filter((car) => !isOut(car));
    return running.sort((a, b) => b.points - a.points)[0] ?? own;
  }

  #followRound(round: Round): void {
    const last = this.#round;
    this.#round = round;
    if (!last) return;
    if (round.number !== last.number) {
      this.#debris.clear();
      this.#trails.clear();
    }
    const secondsLeft = ({ phase, ticks }: Round) =>
      phase === 'ready' ? Math.ceil((READY_TICKS - ticks) / TICK_RATE) : 0;
    if (round.phase === 'fight' && last.phase === 'ready') {
      this.#sounds.play('go', { volume: 0.5, vary: 0 });
      this.#arena.excitement = 1;
    } else if (secondsLeft(round) > 0 && secondsLeft(round) !== secondsLeft(last)) {
      this.#sounds.play('beep', { volume: 0.5, vary: 0 });
    }
    if (round.phase === 'over' && last.phase === 'fight') {
      this.#sounds.play('cheer');
      this.#arena.excitement = 1.4;
    }
  }

  #updateCar(car: Car, delta: number, watched: boolean, driverView: boolean): void {
    let entry = this.#cars.get(car.slot);
    if (!entry) {
      entry = { model: new CarModel(this.#assets, car.slot), last: car };
      this.#cars.set(car.slot, entry);
      this.scene.add(entry.model.object);
    }
    const { model, last } = entry;
    entry.last = car;
    model.update(car, delta, watched && driverView);

    const velocity = new THREE.Vector3(car.vx, car.vy, car.vz);
    const speed = velocity.length();
    for (const part of model.shed) {
      const away = part.position.clone().sub(model.object.position).normalize();
      this.#debris.add(part, away.multiplyScalar(3).addScaledVector(velocity, 0.7).setY(4));
      this.#playAt('clank', car, 0.6);
    }
    this.#debris.kick(car, velocity, 1.9);

    this.#showHits(car, last, model, watched);
    this.#showWheels(car, model.contacts, velocity);
    this.#showEngine(car, model, speed, delta, watched);
  }

  #showHits(car: Car, last: Car, model: CarModel, watched: boolean): void {
    let worst: keyof Dents | undefined;
    let hit = 0;
    for (const zone of Object.keys(car.dents) as (keyof Dents)[]) {
      const more = car.dents[zone] - last.dents[zone];
      hit += Math.max(0, more);
      if (more > 0 && (!worst || more > car.dents[worst] - last.dents[worst])) worst = zone;
    }
    if (worst && hit > 1) {
      const at = model.object.localToWorld(ZONE_CENTERS[worst].clone());
      const drift = { x: car.vx * 0.5, y: 2, z: car.vz * 0.5 };
      this.#sparks.burst({
        ...{ at, drift, color: '#ffb45a', spread: 0.4 },
        ...{ count: Math.min(40, 5 + hit), size: 0.09, life: 0.45, speed: 6, gravity: 12 },
      });
      this.#smoke.burst({
        ...{ at, color: '#a08a6c', count: 3 + hit / 8, size: 1.1, life: 0.8, speed: 1.6 },
        ...{ gravity: -0.5, spread: 0.6 },
      });
      this.#playAt(hit > 14 ? 'crash' : 'bump', car, Math.min(1, 0.3 + hit / 45));
      this.#arena.excitement = Math.min(1.2, this.#arena.excitement + hit / 90);
      if (watched) this.#view.shake(hit / 30);
    }
    if (isOut(car) && !isOut(last)) {
      const at = model.object.localToWorld(new THREE.Vector3(0, 0.4, 1.4));
      this.#sparks.burst({
        ...{ at, color: '#ff8a2e', count: 60, size: 0.9, life: 0.6, speed: 5, gravity: -3 },
      });
      this.#smoke.burst({
        ...{ at, color: '#1c1a19', count: 24, size: 2.2, life: 2.2, speed: 2, gravity: -1.6 },
      });
      this.#playAt('explosion', car, 1);
      this.#arena.excitement = 1.2;
    }
    if (last.vy < -4 && car.vy > last.vy + 2.5) {
      this.#playAt('land', car, Math.min(1, -last.vy / 9));
      if (watched) this.#view.shake(-last.vy / 25);
    }
  }

  #showWheels(car: Car, contacts: readonly Contact[], velocity: THREE.Vector3): void {
    const across = new THREE.Vector3(1, 0, 0).applyQuaternion(
      new THREE.Quaternion(car.rotation.x, car.rotation.y, car.rotation.z, car.rotation.w),
    );
    const speed = Math.hypot(car.vx, car.vz);
    let sliding = 0;
    for (const { wheel, at, slip, state } of contacts) {
      const moving = speed > 1.5;
      const scrapes = state === 'gone' && moving;
      const strength = scrapes ? 0.8 : moving ? Math.min(0.65, (slip - 2.2) / 6) : 0;
      sliding = Math.max(sliding, strength);
      const half = state === 'gone' ? 0.05 : 0.11;
      const left = at.clone().addScaledVector(across, half);
      const right = at.clone().addScaledVector(across, -half);
      left.y = groundHeight(left.x, left.z) + 0.03;
      right.y = groundHeight(right.x, right.z) + 0.03;
      this.#trails.extend(`${car.slot}${wheel}`, left, right, strength);
      if (strength > 0.15 && Math.random() < 0.3) {
        this.#smoke.burst({
          ...{ at, color: '#b3966f', count: 1, size: 0.9 + strength, life: 1, speed: 0.6 },
          ...{ gravity: -0.6, drift: { x: velocity.x * 0.25, y: 0.5, z: velocity.z * 0.25 } },
        });
      }
      if (scrapes && Math.random() < speed / 40) {
        this.#sparks.burst({ at, color: '#ffc36b', count: 2, size: 0.06, speed: 3, gravity: 9 });
      }
    }
    // Wheels in the air end their marks.
    for (const wheel of ['frontLeft', 'frontRight', 'rearLeft', 'rearRight']) {
      if (contacts.some((contact) => contact.wheel === wheel)) continue;
      const nowhere = new THREE.Vector3();
      this.#trails.extend(`${car.slot}${wheel}`, nowhere, nowhere, 0);
    }
    const { volume, pan } = this.#hear(car);
    const loudness = Math.max(0, sliding - 0.1) * 0.5 * volume;
    this.#sounds.loop('skid', { volume: loudness, pan, rate: 0.8 + speed / 60 }, car.slot);
  }

  #showEngine(car: Car, model: CarModel, speed: number, delta: number, watched: boolean): void {
    const { volume, pan } = this.#hear(car);
    const runs = !isOut(car);
    // Three imaginary gears.
    const gear = (speed / ENGINE.topSpeed) * 3;
    const revs = 0.55 + (gear % 1) * 0.5 + Math.min(2, Math.floor(gear)) * 0.16;
    const load = Math.abs(car.controls.throttle);
    const cough = car.engine < 45 && Math.random() < 0.12 ? 0.6 : 1;
    this.#sounds.loop(
      'engine',
      {
        volume: runs ? (0.1 + 0.16 * load) * volume * (watched ? 1 : 0.6) * cough : 0,
        rate: (revs + load * 0.12) * cough * (0.94 + car.slot * 0.02),
        pan,
      },
      car.slot,
    );
    this.#sounds.loop('fire', { volume: isBurning(car) ? 0.4 * volume : 0, pan }, car.slot);
    this.#sounds.loop(
      'horn',
      { volume: car.controls.horn ? 0.35 * volume : 0, pan, rate: 0.85 + car.slot * 0.05 },
      car.slot,
    );

    // White steam first, then black smoke, then fire.
    const trouble = car.engine === 0 ? 0.35 : Math.max(0, (60 - car.engine) / 60);
    if (Math.random() < trouble * delta * 26) {
      const at = model.object.localToWorld(new THREE.Vector3(0, 0.5, 1.45));
      const shade = car.engine === 0 ? 0.08 : 0.1 + 0.6 * Math.max(0, (car.engine - 20) / 40);
      this.#smoke.burst({
        ...{ at, color: new THREE.Color().setScalar(shade), count: 1, size: 0.9 + trouble },
        ...{ life: 1.8, speed: 0.4, gravity: -2, spread: 0.3 },
        drift: { x: car.vx * 0.35, y: 1, z: car.vz * 0.35 },
      });
    }
    if (isBurning(car) && Math.random() < delta * 40) {
      const at = model.object.localToWorld(new THREE.Vector3(0, 0.42, 1.4));
      this.#sparks.burst({
        ...{ at, color: '#ff7a22', count: 2, size: 0.6, life: 0.45, speed: 0.6, spread: 0.35 },
        ...{ gravity: -5, drift: { x: car.vx * 0.8, y: 1, z: car.vz * 0.8 } },
      });
    }
  }

  #hear({ x, y, z }: THREE.Vector3Like): { volume: number; pan: number } {
    const seen = this.camera.worldToLocal(new THREE.Vector3(x, y, z));
    const distance = seen.length();
    return { volume: 1 / (1 + (distance / 11) ** 2), pan: (seen.x / Math.max(6, distance)) * 0.8 };
  }

  #playAt(name: SoundName, at: THREE.Vector3Like, loudness: number): void {
    const { volume, pan } = this.#hear(at);
    this.#sounds.play(name, { volume: loudness * Math.sqrt(volume), pan });
  }
}
