import {
  type AnimatedModel,
  AnimatedModel as Copy,
  Debris,
  type Fluid,
  Gore,
  GUTS,
  getPart,
  HEAD,
  middleOf,
  Particles,
  pick,
  type Sounds,
  shotWounds,
  TRAMPLED,
  type View,
  type Wounds,
} from '@peer/engine';
import * as THREE from 'three';
import {
  type Alien,
  BEAM,
  type Body,
  type Crowd,
  chaseAt,
  type Entity,
  heightAt,
  type Input,
  isDriving,
  isFlat,
  isOver,
  LEVEL,
  type Person,
  type Rocket,
  reachOf,
  roadYaw,
  SPECIES,
  STAGE,
  type Stage,
  shoulderOf,
  speedOf,
  TICK_RATE,
  type Truck,
  WEAPONS,
  type World,
  wayOf,
} from '../../../rules/index.ts';
import type { Intent } from '../input.ts';
import type { GameAssets, SoundName } from '../manifest.ts';
import { TruckCamera, type Watched } from './camera.ts';
import {
  BodyFigure,
  createEverybody,
  createPerson,
  createProp,
  eatenEnough,
  GreyFigure,
  PersonFigure,
  SaucerFigure,
} from './figures.ts';
import { HelpSigns } from './help-signs.ts';
import { buildHorizon, buildLand, HAZE } from './land-view.ts';
import { Posts } from './posts.ts';
import { Shots } from './shots.ts';
import { TruckModel } from './truck-model.ts';

/** How the view learns what to draw, and tells what the player wants. */
export interface Theatre {
  world(): { world: World; playerId: number };
  /** `behind` is whether the camera is behind the truck. */
  intent(behind: boolean): Intent;
  send(input: Input): void;
}

const BREAKFAST: Fluid = ['#8f8a22', '#a8a03a', '#c9a24a'];
const RUNS: Fluid = ['#5a3a14', '#6e4a1a', '#7d5a20', '#4a2f12'];
const SLIME: Fluid = ['#5fd02a', '#48b81f', '#86ea3e'];
/** A prediction that was wrong should not fire twice, not within this part of the cooldown. */
const CERTAIN = 0.4;
/** The mouse only has to be this close to an alien, as a part of the height of the screen. */
const AIM_HELP = 0.045;
const ILLNESS_SOUNDS = { vomit: 'retch', cough: 'cough', squat: 'squits' } as const;

interface TruckEntry {
  model: TruckModel;
  last: Truck;
  inAir: number;
  hollered: boolean;
}

/** What is left of somebody who was blown up. */
const blownUp = (id: number): Wounds =>
  pick<Wounds>(
    [
      { off: ['arm_L', 'leg_R', 'head'], spills: [...GUTS, 'ribs', 'eyeball'] },
      { off: ['spine', 'leg_L'], spills: [...GUTS, 'ribs', 'bone'] },
      { off: ['leg_L', 'leg_R', 'arm_R'], spills: [...GUTS, 'steak', 'bone'] },
      { off: ['arm_L', 'arm_R'], pops: true, spills: [...HEAD, ...GUTS] },
    ],
    id,
  );
const deathOf = ({ cause, part }: Alien, id: number): Wounds =>
  cause === 'truck'
    ? { ...TRAMPLED, spills: [...(TRAMPLED.spills ?? []), 'steak'] }
    : cause === 'blast'
      ? blownUp(id)
      : shotWounds(part, id);
const endOf = ({ cause, part }: Body, id: number): Wounds =>
  cause === 'fall' || cause === 'jump'
    ? { off: [] }
    : cause === 'wreck' || cause === 'blast'
      ? blownUp(id)
      : cause === 'beam'
        ? { off: [], pops: true, spills: [...HEAD, 'eyeball', 'brain'] }
        : shotWounds(part, id);

/** Draws the game, and turns changes between frames into effects, sounds and worse. */
export class GameView implements View {
  readonly scene = new THREE.Scene();
  readonly #side = new TruckCamera();
  readonly camera = this.#side.camera;
  readonly #assets: GameAssets;
  readonly #sounds: Sounds<SoundName>;
  readonly #theatre: Theatre;

  readonly #trucks = new Map<number, TruckEntry>();
  readonly #people = new Map<number, { figure: PersonFigure; last: Person; firedAt: number }>();
  readonly #greys = new Map<number, { figure: GreyFigure; last: Alien }>();
  readonly #saucers = new Map<number, { figure: SaucerFigure; last: Alien }>();
  readonly #bodies = new Map<number, { figure: BodyFigure; last: Body }>();
  readonly #rockets = new Map<number, { object: THREE.Object3D; last: Rocket }>();
  /** The dead whose time is over sink into the ground. */
  #sinking: { model: AnimatedModel; left: number }[] = [];

  readonly #signs = new HelpSigns();
  readonly #posts = new Posts();
  readonly #horizon = buildHorizon();
  readonly #shots = new Shots();
  readonly #debris = new Debris(heightAt, 70);
  readonly #sparks = new Particles(1100);
  readonly #smoke = new Particles(900, 'smoke');
  readonly #red: Gore;
  readonly #green: Gore;
  readonly #sun = new THREE.DirectionalLight('#ffdcae', 3.3);
  readonly #flash = new THREE.PointLight('#ffb35a', 0, 16, 1.6);
  readonly #ray = new THREE.Raycaster();
  #world: World = new Map();
  #stage: Stage | undefined;
  /** How loud beams are, and how close to the end the head in one is. */
  #beaming = 0;
  #strain = 0;

  constructor(assets: GameAssets, sounds: Sounds<SoundName>, theatre: Theatre) {
    this.#assets = assets;
    this.#sounds = sounds;
    this.#theatre = theatre;
    const play = (sound: SoundName, at: THREE.Vector3Like, volume: number) =>
      this.#playAt(sound, at, volume);
    this.#red = new Gore({ parts: assets.gore, heightAt, play, capacity: 0.8 });
    this.#green = new Gore({
      ...{ parts: assets.slime, heightAt, play, blood: SLIME, hole: '#1d4a10', build: 0.62 },
      ...{ gut: ['#9ad08a', '#4f8f56'], size: 0.8 },
    });
    // The whole evening fits above the hills.
    assets.sky.repeat.y = 2.6;
    assets.sky.offset.y = -1.6;
    this.scene.background = assets.sky;
    this.scene.fog = new THREE.Fog(HAZE, 45, 190);
    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.set(2048, 2048);
    this.#sun.shadow.normalBias = 0.05;
    Object.assign(this.#sun.shadow.camera, { left: -26, right: 26, top: 22, bottom: -16, far: 90 });
    this.scene.add(
      ...[
        buildLand(assets),
        this.#posts.object,
        this.#signs.object,
        this.#horizon,
        this.#shots.object,
        this.#debris.object,
        this.#red.object,
      ],
      ...[this.#green.object, this.#smoke.object, this.#sparks.object],
      ...[this.#sun, this.#sun.target, this.#flash],
      new THREE.HemisphereLight('#b9b6e6', '#8d7350', 2.2),
    );
  }

  rehearse(): THREE.Object3D {
    const group = new THREE.Group();
    for (const model of createEverybody(this.#assets)) {
      model.prepareHits();
      group.add(model.object);
    }
    const { props, gore, slime, aliens } = this.#assets;
    for (const { scene } of [props, gore, slime, aliens]) {
      group.add(new Copy({ scene, animations: [] }).object);
    }
    group.add(new TruckModel(this.#assets, 0).object);
    for (const species of ['saucer', 'mothership'] as const) {
      group.add(new SaucerFigure(this.#assets, species).object);
    }
    const limb = createEverybody(this.#assets)[1]?.sever('head');
    if (limb) group.add(limb);
    const [human, grey] = [
      createPerson(this.#assets, 'cousin_8'),
      createPerson(this.#assets, 'grey'),
    ];
    group.add(human.object, this.#red.rehearse(human));
    group.add(grey.object, this.#green.rehearse(grey));
    return group;
  }

  update(delta: number, time: number): void {
    const { world, playerId } = this.#theatre.world();
    this.#world = world;
    const own = world.get(playerId);
    const intent = this.#theatre.intent(own?.kind === 'crowd' && !isFlat(own.x));
    if (own?.kind === 'crowd') {
      const aim = this.#aimAt(intent.pointer, own);
      const { drive, steer, fire, board } = intent;
      this.#theatre.send({ drive, steer, fire, board, ...aim });
    }
    const stage = world.get(STAGE);
    if (stage?.kind === 'stage') this.#follow(stage);

    for (const [id, entity] of world) {
      if (entity.kind === 'truck')
        this.#showTruck(id, entity, entity.owner === playerId, delta, time);
    }
    const guns = this.#countGuns(world);
    let hum = 0;
    this.#beaming = 0;
    for (const [id, entity] of world) {
      if (entity.kind === 'body') this.#showBody(id, entity, delta);
      else if (entity.kind === 'person')
        this.#showPerson(id, entity, entity.owner === playerId, guns, delta, time);
      else if (entity.kind === 'hideout') this.#signs.show(id, entity, time);
      else if (entity.kind === 'bolt' && this.#shots.showBolt(id, entity)) this.#hearBolt(entity);
      else if (entity.kind === 'rocket') this.#showRocket(id, entity, delta);
      else if (entity.kind !== 'alien') continue;
      else if (entity.species === 'grey') this.#showGrey(id, entity, delta);
      else {
        this.#showSaucer(id, entity, delta, time);
        hum = Math.max(hum, this.#hear(entity).volume);
      }
    }
    for (const [id, { figure, last }] of this.#saucers) this.#showBeam(id, figure, last, time);
    this.#sounds.loop('hum', { volume: hum * 0.4 });
    this.#sounds.loop('beam', { volume: this.#beaming * 0.6, rate: 0.8 + this.#strain });
    this.#cleanUp(delta);

    this.#watch(own?.kind === 'crowd' ? own : undefined, intent.pointer, delta, time);
    const running = [...this.#trucks.values()].map(({ last }) => last);
    for (const at of this.#posts.update(running, this.#debris, delta)) {
      this.#playAt('clank', at, 0.5);
    }
    this.#shots.update(delta);
    this.#debris.update(delta);
    this.#red.update(delta);
    this.#green.update(delta);
    this.#sparks.update(delta);
    this.#smoke.update(delta);
    this.#flash.intensity *= Math.exp(-delta * 16);
  }

  // ---- Looking and aiming ----

  #watch(own: Crowd | undefined, pointer: Intent['pointer'], delta: number, time: number): void {
    const truck = own && this.#world.get(own.truck);
    const watched: Watched | undefined =
      truck?.kind === 'truck' ? truck : own && { ...own, yaw: roadYaw(own.x) };
    if (watched) this.#side.update(watched, pointer, delta, time);
    else this.#side.idle(heightAt(LEVEL.start, 0), LEVEL.start, time);
    const { swung, at } = this.#side;
    const { x, z } = this.camera.position;
    // Shadows are only where the camera looks.
    const lit = watched ? at : { x, y: heightAt(x, 0) + 4, z: 0 };
    const target = { x: lit.x + 13 * swung, y: lit.y - 1.6, z: lit.z * swung - 3 * (1 - swung) };
    this.#sun.target.position.copy(target);
    this.#sun.position.set(target.x - 14, target.y + 28, target.z + 27);
    this.#horizon.visible = swung > 0;
    this.#horizon.position.set(x, 0, z * 0.8);
  }

  /** What the mouse points at, from where the crowd is. Next to an alien it is that alien. */
  #aimAt(pointer: Intent['pointer'], truck: Crowd): Pick<Input, 'aimX' | 'aimY' | 'aimZ'> {
    this.camera.updateMatrixWorld();
    this.#ray.setFromCamera(new THREE.Vector2(pointer.x, pointer.y), this.camera);
    const flat = isFlat(truck.x);
    const lane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -truck.z);
    const at =
      (flat ? this.#ray.ray.intersectPlane(lane, new THREE.Vector3()) : this.#meetGround()) ??
      new THREE.Vector3().copy(truck);
    const half = Math.tan((this.camera.fov / 2) * THREE.MathUtils.DEG2RAD);
    let best = Number.POSITIVE_INFINITY;
    for (const entity of this.#world.values()) {
      if (entity.kind !== 'alien' || entity.action === 'dead') continue;
      const { low, high, halfWidth } = SPECIES[entity.species];
      // They stand at other distances from the camera than the crowd does.
      const middle = new THREE.Vector3(entity.x, entity.y + (low + high) / 2, entity.z);
      const seen = middle.clone().project(this.camera);
      if (seen.z > 1) continue;
      const away = Math.hypot((seen.x - pointer.x) * this.camera.aspect, seen.y - pointer.y) / 2;
      const size = halfWidth / (2 * middle.distanceTo(this.camera.position) * half);
      if (away > AIM_HELP + size || away > best) continue;
      best = away;
      at.copy(middle);
      // Big ones can be hit where one likes.
      if (away < size && entity.species !== 'grey') {
        this.#ray.ray.at(middle.distanceTo(this.camera.position), at);
      }
    }
    const within = (value: number, low: number, high: number) =>
      Math.max(low, Math.min(high, value));
    return {
      aimX: within(at.x - truck.x, -79, 79),
      aimY: within(at.y - truck.y, -29, 59),
      aimZ: flat ? 0 : within(at.z - truck.z, -79, 79),
    };
  }

  /** Where the mouse points at the ground, or somewhere in the sky. */
  #meetGround(): THREE.Vector3 {
    const at = new THREE.Vector3();
    for (let away = 8; away < 65; away += 1) {
      this.#ray.ray.at(away, at);
      if (at.y < heightAt(at.x, at.z)) break;
    }
    return at;
  }

  // ---- The show as a whole ----

  #follow(stage: Stage): void {
    const last = this.#stage;
    this.#stage = stage;
    const fighting = stage.phase === 'fight';
    this.#sounds.loop('banjo', {
      ...{
        volume: stage.phase === 'lost' ? 0 : fighting ? 0.15 : 0.08,
        rate: fighting ? 1.14 : 0.92,
      },
    });
    this.#sounds.loop('crickets', { volume: fighting ? 0 : 0.12 });
    if (!last || last.phase === stage.phase) return;
    if (fighting) this.#sounds.play(stage.wave % 5 === 4 ? 'alarm' : 'gibber', { volume: 0.5 });
    if (stage.phase === 'lull' && last.phase === 'fight')
      this.#sounds.play('strum', { volume: 0.7, vary: 0 });
    if (last.phase === 'lost') {
      for (const mess of [this.#red, this.#green, this.#debris]) mess.clear();
    }
  }

  #cleanUp(delta: number): void {
    // A wrong prediction may give an id to something else.
    const isThere = (id: number, ...kinds: Entity['kind'][]) => {
      const kind = this.#world.get(id)?.kind;
      return kind !== undefined && kinds.includes(kind);
    };
    for (const [id, { figure }] of this.#people) {
      if (isThere(id, 'person')) continue;
      figure.dispose();
      this.#people.delete(id);
    }
    for (const [id, { model }] of this.#trucks) {
      if (isThere(id, 'truck')) continue;
      model.dispose();
      this.#trucks.delete(id);
      this.#sounds.loop('engine', { volume: 0 }, id);
      this.#sounds.loop('fire', { volume: 0 }, id);
    }
    for (const [id, { figure, last }] of this.#greys) {
      if (isThere(id, 'alien')) continue;
      this.#greys.delete(id);
      if (last.action === 'dead') this.#sinking.push({ model: figure.model, left: 1.5 });
      else figure.dispose();
    }
    for (const [id, { figure, last }] of this.#bodies) {
      if (isThere(id, 'body')) continue;
      this.#bodies.delete(id);
      if (eatenEnough(last)) {
        this.#red.devour(middleOf(figure.model));
        this.#playAt('burp', last, 1);
        figure.dispose();
      } else this.#sinking.push({ model: figure.model, left: 1.5 });
    }
    for (const [id, { figure, last }] of this.#saucers) {
      if (isThere(id, 'alien')) continue;
      this.#saucers.delete(id);
      figure.dispose();
      if (last.action === 'dead') this.#crash(last);
    }
    for (const [id, { object, last }] of this.#rockets) {
      if (isThere(id, 'rocket')) continue;
      this.#rockets.delete(id);
      object.removeFromParent();
      this.#explode(new THREE.Vector3(last.x, last.y, last.z), 1);
    }
    for (const { x, y, z } of this.#shots.spent((id) => isThere(id, 'bolt'))) {
      this.#sparks.burst({
        at: { x, y, z },
        color: '#9dff6a',
        count: 14,
        size: 0.16,
        life: 0.3,
        speed: 4,
        gravity: 5,
      });
    }
    this.#sinking = this.#sinking.filter((entry) => {
      entry.left -= delta;
      entry.model.object.position.y -= delta * 0.4;
      if (entry.left <= 0) entry.model.dispose();
      return entry.left > 0;
    });
  }

  #explode(at: THREE.Vector3, size: number): void {
    const burst = { at, spread: 0.5 * size };
    this.#sparks.burst({
      ...burst,
      color: '#ffcf6a',
      count: 40,
      size: 1.1 * size,
      life: 0.35,
      speed: 7 * size,
    });
    this.#sparks.burst({
      ...burst,
      color: '#ff6a1e',
      count: 60,
      size: 0.9 * size,
      life: 0.6,
      speed: 5 * size,
      gravity: -3,
    });
    this.#sparks.burst({
      ...burst,
      color: '#ffe0a0',
      count: 40,
      size: 0.12,
      life: 0.9,
      speed: 12,
      gravity: 14,
    });
    this.#smoke.burst({
      ...burst,
      color: '#2b2624',
      count: 22,
      size: 2 * size,
      life: 2,
      speed: 2.4 * size,
      gravity: -1.5,
    });
    this.#smoke.burst({
      ...burst,
      color: '#8f7455',
      count: 16,
      size: 1.6 * size,
      life: 1.1,
      speed: 5 * size,
      gravity: 1,
    });
    this.#light(at, 260 * size);
    this.#playAt('explosion', at, 1);
    this.#side.shake((0.5 * size) / (1 + at.distanceTo(this.#side.at) / 12));
  }

  #light(at: THREE.Vector3, power: number): void {
    if (power < this.#flash.intensity) return;
    this.#flash.position.copy(at).add({ x: 0, y: 0.5, z: 1 });
    this.#flash.intensity = power;
  }

  // ---- Trucks ----

  #showTruck(id: number, truck: Truck, own: boolean, delta: number, time: number): void {
    let entry = this.#trucks.get(id);
    if (!entry) {
      const model = new TruckModel(this.#assets, truck.paint);
      this.scene.add(model.object);
      entry = { model, last: truck, inAir: 0, hollered: false };
      this.#trucks.set(id, entry);
    }
    const { model, last } = entry;
    entry.last = truck;
    model.update(truck, delta, time);
    const velocity = new THREE.Vector3(truck.vx, truck.vy, truck.vz);
    for (const part of model.shed) {
      const away = part.position.clone().sub(model.object.position).normalize();
      this.#debris.add(
        part,
        away.multiplyScalar(4).addScaledVector(velocity, 0.6).add({ x: 0, y: 5, z: 1.5 }),
      );
      this.#playAt('clank', truck, 0.7);
    }
    this.#debris.kick(model.object.position, velocity, 1.7);
    this.#showDamage(truck, last, model, own);
    this.#showDriving(id, truck, last, entry, own, delta);
  }

  #showDamage(truck: Truck, last: Truck, model: TruckModel, own: boolean): void {
    for (const [zone, ahead] of [
      ['front', 2.3],
      ['middle', 0.2],
      ['rear', -2.4],
    ] as const) {
      const more = truck.dents[zone] - last.dents[zone];
      if (more < 4) continue;
      const at = model.place(ahead, 0.5, 0.9);
      this.#sparks.burst({
        at,
        color: '#ffb45a',
        count: 10 + more,
        size: 0.09,
        life: 0.45,
        speed: 6,
        gravity: 12,
        spread: 0.4,
      });
      this.#playAt('crash', truck, Math.min(1, 0.35 + more / 60));
      if (own) this.#side.shake(more / 60);
    }
    if (isOver(truck) && !isOver(last) && isDriving(truck)) {
      this.#playAt('yeehaw', truck, 0.9);
      this.#playAt('horn', truck, 0.8);
    }
    if (truck.wrecked > 0 && last.wrecked === 0 && truck.wrecked < 20) {
      this.#explode(model.place(0.8, 0.6), 1.7);
      this.#playAt('scream', truck, 0.8);
    }
    if (last.owner === 0 && truck.owner !== 0) this.#playAt('horn', truck, 0.4);
  }

  #showDriving(
    id: number,
    truck: Truck,
    last: Truck,
    entry: TruckEntry,
    own: boolean,
    delta: number,
  ): void {
    const { model } = entry;
    const { volume, pan } = this.#hear(truck);
    const whole = isDriving(truck);
    const drives = whole && truck.owner !== 0;
    const speed = Math.abs(speedOf(truck));
    const gear = (speed / 20) * 3;
    const revs =
      model.flying && truck.drive
        ? 1.75
        : 0.55 + (gear % 1) * 0.45 + Math.min(2, Math.floor(gear)) * 0.18;
    const load = Math.abs(truck.drive);
    this.#sounds.loop(
      'engine',
      {
        volume: drives ? (0.09 + 0.13 * load) * volume * (own ? 1 : 0.6) : 0,
        rate: revs + load * 0.12,
        pan,
      },
      id,
    );
    this.#sounds.loop(
      'fire',
      { volume: truck.wrecked || truck.health < 20 ? 0.4 * volume : 0, pan },
      id,
    );

    entry.inAir = model.flying ? entry.inAir + delta : 0;
    if (!model.flying) entry.hollered = false;
    if (entry.inAir > 0.4 && drives && !entry.hollered) {
      entry.hollered = true;
      this.#playAt('yeehaw', truck, 0.7);
      this.#playAt('horn', truck, 0.45);
    }
    if (last.vy < -4.5 && truck.vy > last.vy + 2) {
      this.#playAt('land', truck, Math.min(1, -last.vy / 9));
      if (own) this.#side.shake(-last.vy / 28);
      for (const ahead of [1.7, -1.7])
        this.#dust(model.place(ahead, -0.9, 0.8), 8, 1.4, truck, 0.3);
    }
    if (!model.flying && speed > 4 && Math.random() < delta * speed * 2.4) {
      const side = Math.random() < 0.5 ? 0.8 : -0.8;
      this.#dust(
        model.place(speedOf(truck) > 0 ? -1.9 : 1.9, -0.85, side),
        1,
        0.8 + speed * 0.04,
        truck,
        0.2,
      );
    }
    if (drives && Math.random() < delta * (4 + 26 * load)) {
      const at = model.place(-0.8, 1.72, Math.random() < 0.5 ? 0.76 : -0.76);
      this.#smoke.burst({
        at,
        color: load ? '#38332f' : '#8b8680',
        count: 1,
        size: 0.35 + load * 0.25,
        life: 0.9,
        speed: 0.3,
        gravity: -2,
        drift: { x: truck.vx * 0.4, y: 1.6, z: truck.vz * 0.4 },
      });
    }
    const trouble = whole ? Math.max(0, (55 - truck.health) / 55) : 1;
    if (Math.random() < trouble * delta * 30) {
      const at = model.place(1.7, 0.6, 0);
      this.#smoke.burst({
        at,
        color: new THREE.Color().setScalar(0.05 + truck.health / 90),
        count: 1,
        size: 0.8 + trouble,
        life: 1.7,
        speed: 0.4,
        gravity: -2,
        spread: 0.4,
        drift: { x: truck.vx * 0.35, y: 1, z: truck.vz * 0.35 },
      });
    }
    if ((!whole || truck.health < 20) && Math.random() < delta * 60) {
      const at = model.place(whole ? 1.7 : Math.random() * 4 - 2, 0.5, Math.random() - 0.5);
      this.#sparks.burst({
        at,
        color: '#ff7a22',
        count: 2,
        size: 0.65,
        life: 0.5,
        speed: 0.6,
        spread: 0.35,
        gravity: -5,
        drift: { x: truck.vx * 0.8, y: 1, z: truck.vz * 0.8 },
      });
    }
  }

  /** Some of it comes along with what raised it. */
  #dust(
    at: THREE.Vector3,
    count: number,
    size: number,
    { vx, vz } = { vx: 0, vz: 0 },
    share = 0,
  ): void {
    this.#smoke.burst({
      at,
      color: '#b08f68',
      count,
      size,
      life: 1,
      speed: 1,
      gravity: -0.5,
      spread: 0.3,
      drift: { x: vx * share, y: 0.6, z: vz * share },
    });
  }

  /** How many shoot at most, as ten guns should not be ten times as loud. */
  #countGuns(world: World): number {
    return [...world.values()].filter(({ kind }) => kind === 'person').length;
  }

  #showPerson(
    id: number,
    person: Person,
    own: boolean,
    guns: number,
    delta: number,
    time: number,
  ): void {
    let entry = this.#people.get(id);
    // Whoever has recovered has no holes any more.
    const patched = entry !== undefined && entry.last.health < person.health;
    if (!entry?.figure.isFor(person) || patched) {
      const isNew = !entry;
      entry?.figure.dispose();
      entry = { figure: new PersonFigure(this.#assets, person), last: person, firedAt: 0 };
      this.#people.set(id, entry);
      if (isNew && person.truck === 0) this.#playAt('yeehaw', person, 0.35);
    }
    const { figure, last } = entry;
    entry.last = person;
    const truck = this.#trucks.get(person.truck);
    const footing = truck
      ? { parent: truck.model.object, ...truck.last, flying: truck.model.flying }
      : { parent: this.scene, angle: 0, yaw: 0, flying: false };
    // Its truck may be there only a moment later.
    figure.update(truck ? person : { ...person, truck: 0 }, footing, delta, time);
    if (last.truck !== 0 && person.truck === 0 && Math.abs(person.vx) > 6) {
      this.#playAt('holler', person, 0.6);
    }

    const pause = (WEAPONS[person.weapon].cooldown / TICK_RATE) * CERTAIN;
    if (person.cooldown > last.cooldown && time - entry.firedAt > pause) {
      entry.firedAt = time;
      figure.fired();
      this.#fire(person, figure, own, Math.min(1, 2 / Math.sqrt(guns)));
    }
    if (person.health < last.health) this.#hitPerson(figure, person);
    if (person.action !== 'fine') this.#sicken(figure, person, last, delta);
  }

  #fire(person: Person, figure: PersonFigure, own: boolean, loudness: number): void {
    const { weapon, aim, turn } = person;
    const muzzle = figure.muzzle();
    const way = wayOf(aim, turn);
    const big = weapon === 'launcher';
    this.#sparks.burst({
      at: muzzle,
      color: '#ffd27a',
      count: big ? 26 : 12,
      size: big ? 0.6 : 0.42,
      life: 0.09,
      speed: 3,
      spread: 0.08,
      drift: { x: way.x * 7, y: way.y * 7, z: way.z * 7 },
    });
    this.#smoke.burst({
      at: muzzle,
      color: '#b7aea2',
      count: big ? 10 : 3,
      size: big ? 0.8 : 0.4,
      life: 0.7,
      speed: 0.6,
      gravity: -0.8,
      drift: {
        x: way.x * 2 + person.vx * 0.5,
        y: way.y * 2,
        z: way.z * 2 + person.vz * 0.5,
      },
    });
    this.#light(muzzle, big ? 60 : 34);
    this.#playAt(big ? 'launch' : weapon, muzzle, (own ? 0.55 : 0.38) * loudness);
    if (own) this.#side.shake((big ? 0.14 : 0.035) * loudness);
    if (big) return;
    const { pellets, spread, range } = WEAPONS[weapon];
    const from = shoulderOf(person);
    for (let i = 0; i < pellets; i++) {
      const bend = () => (Math.random() * 2 - 1) * spread;
      const flat = isFlat(from.x);
      const way = wayOf(aim + bend(), flat ? 0 : turn + bend());
      const { distance, id } = reachOf(this.#world, from, way, range);
      const alien = this.#world.get(id);
      const end = new THREE.Vector3().copy(from).addScaledVector(way, distance);
      if (flat && alien?.kind === 'alien') end.z = alien.z;
      this.#shots.trace(muzzle, end, pellets > 1 ? 0.018 : 0.032);
      if (alien?.kind === 'alien' && alien.species !== 'grey') {
        this.#sparks.burst({
          at: end,
          color: '#ffe2a0',
          count: 7,
          size: 0.1,
          life: 0.3,
          speed: 6,
          gravity: 9,
        });
        this.#playAt('ping', end, 0.35);
      } else if (id === 0 && distance < range - 0.5) this.#dust(end, 2, 0.4);
    }
  }

  #hitPerson(figure: PersonFigure, { part }: Person): void {
    const { model } = figure;
    figure.hurt();
    this.#wound(this.#red, model, part, new THREE.Vector3(Math.random() - 0.5, -1, -0.7));
    if (part === 'head') this.#red.knockTeeth(model);
    this.#playAt('holler', middleOf(model), 0.5);
  }

  #sicken(figure: PersonFigure, member: Person, last: Person, delta: number): void {
    const { model, progress } = figure;
    const { action } = member;
    if (action === 'fine') return;
    if (last.action !== action) this.#playAt(ILLNESS_SOUNDS[action], middleOf(model), 0.9);
    const { before, now } = progress;
    if (action === 'cough') return this.#red.cough(model, before, now);
    if (action === 'squat') return this.#red.relieve(model, RUNS, before, now, delta);
    // There is always carrot in it.
    this.#red.vomit(model, BREAKFAST, ['carrot', 'carrot'], before, now, delta);
  }

  /** A hole where something hit this part, flying this way. */
  #wound(gore: Gore, model: AnimatedModel, part: string, way: THREE.Vector3): void {
    if (part === 'none') return;
    const direction = way.normalize();
    model.object.updateWorldMatrix(true, true);
    const bone = model.part(part).getWorldPosition(new THREE.Vector3());
    // The bone is where the part begins.
    if (/^(head|chest)$/.test(part)) bone.y += 0.12;
    const hit = model.hit(
      new THREE.Ray(bone.clone().addScaledVector(direction, -1.5), direction),
      0.06,
    );
    if (hit) gore.shoot(model, hit);
    else gore.bleed(bone, 0.6);
  }

  // ---- Bodies ----

  #showBody(id: number, body: Body, delta: number): void {
    let entry = this.#bodies.get(id);
    const isNew = !entry;
    if (!entry) {
      entry = { figure: new BodyFigure(this.#assets, body, id), last: body };
      this.#bodies.set(id, entry);
      this.scene.add(entry.figure.model.object);
    }
    const { figure } = entry;
    entry.last = body;
    figure.update(body, heightAt(body.x, body.z), delta);
    if (!isNew) return;
    figure.model.object.updateMatrixWorld(true);
    const wounds = endOf(body, id);
    if (body.ticks > 15) return this.#red.settle(figure.model, wounds);
    this.#red.maim(figure.model, wounds);
    if (body.sick) this.#red.erupt(figure.model, BREAKFAST);
    // Without a head nobody screams.
    if (body.cause === 'beam') this.#burst(figure.model);
    else this.#playAt('scream', body, 0.7);
  }

  // ---- Aliens ----

  #showGrey(id: number, alien: Alien, delta: number): void {
    let entry = this.#greys.get(id);
    const known = entry !== undefined;
    if (!entry) {
      entry = { figure: new GreyFigure(this.#assets, alien, id), last: alien };
      this.#greys.set(id, entry);
      this.scene.add(entry.figure.model.object);
    }
    const { figure, last } = entry;
    const { model } = figure;
    entry.last = alien;
    if (last.action === 'aim' && alien.cooldown > last.cooldown) figure.fired();
    if (last.action === 'bite' && alien.action !== 'bite') this.#playAt('bite', alien, 0.8);
    const shooter = this.#nearestCrowd(alien.x);
    figure.update(alien, chaseAt(alien.x) > 0.5 ? shooter : undefined, delta);

    const dead = alien.action === 'dead';
    if (dead && !known) {
      model.object.updateMatrixWorld(true);
      return this.#green.settle(model, deathOf(alien, id));
    }
    const aside = shooter && !isFlat(alien.x) ? alien.z - shooter.z : 0;
    const way = new THREE.Vector3(alien.x - (shooter?.x ?? alien.x - 1), 0, aside + 0.15);
    if (!dead && alien.health < last.health) {
      figure.hurt();
      this.#wound(this.#green, model, alien.part, way);
      if (alien.part === 'head') this.#green.knockTeeth(model);
      this.#playAt('squeal', alien, 0.3);
    }
    if (dead && last.action !== 'dead') {
      model.object.updateMatrixWorld(true);
      if (alien.cause === 'bullet') this.#wound(this.#green, model, alien.part, way);
      this.#green.bleed(middleOf(model), 1.6, shooter && { x: shooter.x, z: shooter.z });
      this.#green.maim(model, deathOf(alien, id));
      this.#playAt('squeal', alien, 0.6);
      if (alien.cause === 'truck') this.#side.shake(0.18);
      if (Math.random() < 0.14) this.#playAt('yeehaw', alien, 0.4);
    }
    if (alien.action === 'eat')
      this.#red.feast(model, this.#bodies.get(alien.meal)?.figure.model, delta);
    else if (!dead && Math.random() < delta * 0.05) this.#playAt('gibber', alien, 0.35);
  }

  #nearestCrowd(x: number): Crowd | undefined {
    let best: Crowd | undefined;
    for (const crowd of this.#world.values()) {
      if (crowd.kind !== 'crowd') continue;
      if (!best || Math.abs(crowd.x - x) < Math.abs(best.x - x)) best = crowd;
    }
    return best;
  }

  #showSaucer(id: number, alien: Alien, delta: number, time: number): void {
    let entry = this.#saucers.get(id);
    if (!entry) {
      const { species } = alien;
      if (species === 'grey') return;
      entry = { figure: new SaucerFigure(this.#assets, species), last: alien };
      this.#saucers.set(id, entry);
      this.scene.add(entry.figure.object);
    }
    const { figure, last } = entry;
    entry.last = alien;
    if (alien.health < last.health) figure.hurt();
    figure.update(alien, delta, time);
    const { halfWidth, health } = SPECIES[alien.species];
    const at = figure.object.position;
    const dead = alien.action === 'dead';
    if (dead && last.action !== 'dead') this.#explode(at.clone(), halfWidth * 0.5);
    const trouble = dead ? 1.6 : Math.max(0, 0.55 - alien.health / health);
    if (Math.random() < trouble * delta * 50) {
      this.#smoke.burst({
        at,
        color: '#26222a',
        count: 1,
        size: 0.6 + halfWidth * 0.4,
        life: 1.6,
        speed: 0.6,
        gravity: -1.4,
        spread: halfWidth * 0.5,
      });
      if (dead)
        this.#sparks.burst({
          at,
          color: '#ff8a2e',
          count: 3,
          size: 0.6,
          life: 0.5,
          speed: 1.5,
          spread: halfWidth * 0.5,
        });
    }
  }

  /** From a saucer to a head: a thin line that warns, and then the real thing. */
  #showBeam(id: number, { object }: SaucerFigure, saucer: Alien, time: number): void {
    const prey = this.#people.get(saucer.prey);
    if (!prey || !this.#world.has(id)) return;
    const { model } = prey.figure;
    const head = model.part('head').getWorldPosition(new THREE.Vector3());
    head.y += 0.12 * model.part('head').scale.y;
    const from = object.position.clone();
    from.y += SPECIES[saucer.species].low;
    const on = saucer.action === 'beam';
    const pressure = prey.last.pressure / BEAM.bursts;
    this.#shots.beam(id, from, head, on ? 0.6 + 0.7 * pressure : 0.05, time);
    if (!on) return;
    this.#beaming = Math.max(this.#beaming, this.#hear(head).volume);
    this.#strain = pressure;
    this.#sparks.burst({
      ...{ at: head, color: '#f08aff', count: 1, size: 0.14, life: 0.25, speed: 3, spread: 0.2 },
    });
  }

  /** The head was under pressure. */
  #burst(model: AnimatedModel): void {
    const at = model.part('neck').getWorldPosition(new THREE.Vector3());
    this.#red.bleed(at, 3);
    this.#sparks.burst({ at, color: '#f08aff', count: 30, size: 0.45, life: 0.35, speed: 7 });
    this.#playAt('pop', at, 1);
  }

  /** A saucer has come down, with somebody in it. */
  #crash({ x, y, z, species }: Alien): void {
    const at = new THREE.Vector3(x, Math.max(y, heightAt(x, z) + 0.4), z);
    const big = species === 'mothership';
    this.#explode(at, big ? 3 : 1.6);
    for (let i = 0; i < (big ? 16 : 6); i++) {
      const scrap = getPart(this.#assets.aliens, `scrap_${i % 3}`).clone();
      scrap.position.copy(at);
      scrap.traverse((child) => {
        if (child instanceof THREE.Mesh) child.geometry.userData.shared = true;
        child.castShadow = true;
      });
      const angle = Math.random() * 2 * Math.PI;
      const speed = 3 + Math.random() * 5;
      this.#debris.add(
        scrap,
        { x: Math.cos(angle) * speed, y: 5 + Math.random() * 6, z: Math.sin(angle) * speed },
        9,
      );
    }
    for (let i = 0; i < (big ? 5 : 1); i++) {
      this.#green.bleed(at, 3);
      this.#green.throwBits([...HEAD, ...GUTS], at, 6);
    }
    this.#playAt('gush', at, 0.8);
    this.#playAt('crash', at, 1);
  }

  // ---- What flies ----

  #hearBolt({ x, y, z, age }: Extract<ReturnType<World['get']>, { kind: 'bolt' }>): void {
    if (age > 6) return;
    this.#playAt('zap', { x, y, z }, 0.5);
    this.#sparks.burst({
      at: { x, y, z },
      color: '#9dff6a',
      count: 8,
      size: 0.35,
      life: 0.15,
      speed: 2,
    });
  }

  #showRocket(id: number, rocket: Rocket, delta: number): void {
    let entry = this.#rockets.get(id);
    if (!entry) {
      entry = { object: createProp(this.#assets, 'rocket'), last: rocket };
      this.#rockets.set(id, entry);
      this.scene.add(entry.object);
    }
    const { object } = entry;
    entry.last = rocket;
    object.position.set(rocket.x, rocket.y, rocket.z);
    const way = new THREE.Vector3(rocket.vx, rocket.vy, rocket.vz).normalize();
    object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), way);
    const at = object.position.clone().addScaledVector(way, -0.35);
    const count = Math.max(1, Math.round(delta * 90));
    this.#smoke.burst({
      at,
      color: '#d8d0c4',
      count,
      size: 0.4,
      life: 1,
      speed: 0.4,
      gravity: -0.4,
      spread: 0.1,
    });
    this.#sparks.burst({ at, color: '#ffb04a', count: 2, size: 0.4, life: 0.12, speed: 1 });
  }

  // ---- Sound ----

  #hear({ x, y, z }: THREE.Vector3Like): { volume: number; pan: number } {
    const { at } = this.#side;
    const distance = Math.hypot(x - at.x, y - at.y, (z - at.z) * 0.6);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    return {
      volume: 1 / (1 + (distance / 15) ** 2),
      pan:
        Math.max(-1, Math.min(1, right.dot({ x: x - at.x, y: y - at.y, z: z - at.z }) / 18)) * 0.7,
    };
  }

  #playAt(name: SoundName, at: THREE.Vector3Like, loudness: number): void {
    const { volume, pan } = this.#hear(at);
    this.#sounds.play(name, { volume: loudness * volume, pan });
  }
}
