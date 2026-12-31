import { AnimatedModel, Particles, type Sounds, type View } from '@peer/engine';
import * as THREE from 'three';
import {
  type Animal,
  type Bandit,
  bulletReach,
  type Entity,
  groundHeight,
  hasTasted,
  ILLNESS,
  type Input,
  isCamp,
  JOURNEY,
  type Journey,
  landOf,
  type Pioneer,
  PLAYER,
  type Player,
  RIFLE,
  regionMix,
  riverX,
  SPECIES,
  type World,
  waterDepth,
} from '../../../rules/index.ts';
import type { Intent } from '../input.ts';
import type { GameAssets, SoundName } from '../manifest.ts';
import { type Aim, aimAt } from './aim.ts';
import { ShoulderCamera } from './camera.ts';
import {
  AnimalFigure,
  BanditFigure,
  BURIED_AFTER,
  createEverybody,
  createPerson,
  createProp,
  type Footing,
  PioneerFigure,
  PlayerFigure,
} from './figure.ts';
import { Gore } from './gore.ts';
import { LandView } from './land-view.ts';
import { Markers } from './markers.ts';
import { Sky } from './sky.ts';
import { WagonView } from './wagon-view.ts';

/** The connection between the picture and the game. */
export interface Stage {
  world(): { world: World; playerId: number };
  intent(): Intent;
  send(input: Input): void;
}

type AnyFigure = PlayerFigure | PioneerFigure | BanditFigure | AnimalFigure;
const HEARING = 90;
/** How much of each frame goes into the next country, while the last one is still in sight. */
const BUILD_MS = 4;

/**
 * Draws the world and lets it be heard. What happened is worked out by comparing each entity
 * with the frame before, so the rules do not have to announce anything.
 */
export class GameView implements View {
  readonly scene = new THREE.Scene();
  readonly #shoulder = new ShoulderCamera();
  readonly camera = this.#shoulder.camera;
  /** What the player aims at, for the HUD. */
  aim: Aim | undefined;
  readonly #assets: GameAssets;
  readonly #sounds: Sounds<SoundName>;
  readonly #stage: Stage;
  readonly #sky: Sky;
  readonly #markers = new Markers();
  readonly #sparks = new Particles(500);
  readonly #dust = new Particles(700, 'smoke');
  readonly #lantern = new THREE.PointLight('#ffb866', 0, 22, 1.4);
  readonly #fireLight = new THREE.PointLight('#ff8a35', 0, 30, 1.3);
  readonly #campfire: THREE.Object3D;
  readonly #figures = new Map<number, AnyFigure>();
  readonly #wagons = new Map<number, WagonView>();
  /** Things that only stand there: graves, remains, crates, flags, signs. */
  readonly #things = new Map<string, THREE.Object3D>();
  readonly #used = new Set<string>();
  readonly #gore: Gore;
  #landView: LandView;
  /** The country of the journey that has just begun, until it is complete. */
  #nextLand: LandView | undefined;
  #lastLand: LandView | undefined;
  #before: World = new Map();
  #puff = 0;

  constructor(assets: GameAssets, sounds: Sounds<SoundName>, stage: Stage) {
    this.#assets = assets;
    this.#sounds = sounds;
    this.#stage = stage;
    this.#sky = new Sky(assets.clouds);
    this.#landView = new LandView(assets, landOf(0));
    this.#landView.build();
    this.#campfire = createProp(assets, 'campfire');
    this.#gore = new Gore(assets, this.#heightAt, (name, at, volume) =>
      this.#play(name, at, volume),
    );
    this.scene.fog = this.#sky.fog;
    this.scene.add(this.#sky.object, this.#landView.object, this.#markers.object);
    this.scene.add(this.#sparks.object, this.#dust.object, this.#campfire);
    this.scene.add(this.#lantern, this.#fireLight, this.#gore.object);
  }

  /** Everybody and everything, and a loose limb: wolves and gore should not make the game stutter. */
  rehearse(): THREE.Object3D {
    this.#markers.rehearse();
    const group = new THREE.Group();
    for (const model of createEverybody(this.#assets)) {
      model.prepareHits();
      group.add(model.object);
    }
    for (const asset of Object.values(this.#assets)) {
      // The people are there already.
      if ('scene' in asset && !asset.scene.getObjectByName('hips'))
        group.add(new AnimatedModel({ scene: asset.scene, animations: [] }).object);
    }
    for (const kind of ['rabbit', 'deer', 'bison', 'wolf', 'bear', 'snake'] as const)
      new AnimatedModel(this.#assets[kind]).prepareHits();
    const limb = new AnimatedModel(this.#assets.wolf).sever('head');
    if (limb) group.add(limb);
    const victim = createPerson(this.#assets, 'bandit_0');
    group.add(victim.object, this.#gore.rehearse(victim));
    return group;
  }

  update(delta: number, time: number): void {
    const { world, playerId } = this.#stage.world();
    const state = world.get(JOURNEY);
    const journey = state?.kind === 'journey' ? state : undefined;
    if (journey) this.#travelTo(journey);

    const own = world.get(playerId);
    const player = own?.kind === 'player' ? own : undefined;
    this.#look(world, player, delta, time);

    this.#markers.begin();
    this.#used.clear();
    for (const [id, entity] of world) this.#show(id, entity, journey, playerId, delta);
    if (journey) this.#showJourney(journey, delta, time);
    this.#markers.end();
    this.#cleanUp(world);
    this.#before = world;

    const focus = player
      ? { x: player.x, y: player.y, z: player.z }
      : { x: 5, y: this.#heightAt(5, 0), z: 0 };
    this.#sky.update(journey?.clock ?? 0, focus, this.camera.position, time);
    this.#landView.update(time, this.camera.position);
    this.#snow(focus, delta);
    this.#sparks.update(delta);
    this.#dust.update(delta);
    this.#gore.update(delta, this.#sky.darkness);
    if (player) this.#hearSurroundings(player);
  }

  // ---- The player ----

  #look(world: World, player: Player | undefined, delta: number, time: number): void {
    const { yaw, pitch, input } = this.#stage.intent();
    const { land } = this.#landView;
    if (!player) {
      this.aim = undefined;
      this.#shoulder.wait(land, time);
      return;
    }
    const wagons = [...world.values()].filter((one) => one.kind === 'wagon');
    this.#shoulder.update(player, { yaw, pitch }, land, wagons, delta);
    this.camera.updateMatrixWorld();
    this.aim = aimAt(this.camera, player, world, land, this.#figures);
    const { pitch: aimPitch, target, wound, flagYaw } = this.aim;
    const aimYaw = input.unflag ? (flagYaw ?? this.aim.yaw) : this.aim.yaw;
    this.#stage.send({ ...input, yaw: aimYaw, pitch: aimPitch, target, wound });

    // A lantern after dark.
    this.#lantern.position.set(
      player.x + Math.sin(yaw) * 0.6,
      player.y + 2,
      player.z + Math.cos(yaw) * 0.6,
    );
    this.#lantern.intensity = this.#sky.darkness * 16;
  }

  #travelTo({ seed, phase }: Journey): void {
    // Only now, when the new one has been drawn: what both use would have to be made again.
    this.#lastLand?.dispose();
    this.#lastLand = undefined;
    if (seed !== (this.#nextLand ?? this.#landView).land.seed) {
      this.#nextLand?.dispose();
      this.#nextLand = new LandView(this.#assets, landOf(seed));
      this.#gore.clear();
    }
    if (!this.#nextLand) return;
    // A party that is back in Missouri after a journey has the first differences far ahead. Whoever
    // has just come into the room could be anywhere, and waits for the country.
    const isBack = phase === 'muster' && this.#before.has(JOURNEY);
    if (!this.#nextLand.build(isBack ? BUILD_MS : undefined)) return;
    this.#lastLand = this.#landView;
    this.#lastLand.object.removeFromParent();
    this.#landView = this.#nextLand;
    this.#nextLand = undefined;
    this.scene.add(this.#landView.object);
  }

  readonly #heightAt = (x: number, z: number) => groundHeight(this.#landView.land, x, z);

  /** Where feet go: on the ground, or a bit under the surface of deep water. */
  #footing(x: number, z: number, height = 1): Footing {
    const depth = waterDepth(this.#landView.land, x, z);
    return { y: this.#heightAt(x, z) + Math.max(0, depth - height), depth };
  }

  // ---- Everybody and everything ----

  #show(
    id: number,
    entity: Entity,
    journey: Journey | undefined,
    playerId: number,
    delta: number,
  ): void {
    const last = this.#before.get(id);
    switch (entity.kind) {
      case 'player': {
        const figure = this.#figure(id, () => new PlayerFigure(this.#assets, entity, id));
        const depth = waterDepth(this.#landView.land, entity.x, entity.z);
        if (last?.kind === 'player')
          this.#reactPlayer(figure as PlayerFigure, entity, last, id === playerId);
        // Swimmers lie lower in the water than the rules have them.
        const y = entity.y - (depth > PLAYER.swimDepth ? 0.35 : 0);
        figure.update(entity as never, { y, depth }, delta);
        if (entity.down > 0) this.#mark('down', entity);
        break;
      }
      case 'pioneer':
        this.#showPioneer(id, entity, last, journey, delta);
        break;
      case 'animal': {
        const figure = this.#figure(id, () => new AnimalFigure(this.#assets, entity));
        if (last?.kind === 'animal') this.#reactAnimal(figure, entity, last);
        else this.#gore.scarAt(figure.model, entity.wound, entity.species);
        figure.update(entity as never, this.#footing(entity.x, entity.z, 0.6), delta);
        break;
      }
      case 'bandit': {
        const figure = this.#figure(id, () => new BanditFigure(this.#assets, entity, id));
        if (last?.kind === 'bandit') this.#reactBandit(figure as BanditFigure, entity, last, id);
        else this.#gore.scarAt(figure.model, entity.wound);
        figure.update(entity as never, this.#footing(entity.x, entity.z), delta);
        break;
      }
      case 'wagon': {
        let wagon = this.#wagons.get(id);
        if (!wagon) {
          wagon = new WagonView(this.#assets, entity.slot);
          this.#wagons.set(id, wagon);
          this.scene.add(wagon.object);
        }
        wagon.update(entity, this.#heightAt, delta);
        if (entity.broken) this.#mark('broken', entity, 3.4);
        if (last?.kind === 'wagon' && entity.broken && !last.broken) {
          this.#play('thump', entity, 1);
          this.#dust.burst({
            ...{ at: wagon.corner, color: '#a8906c', count: 16, size: 1.1, life: 1.6 },
            ...{ speed: 1.3, gravity: -0.15 },
          });
        }
        if (Math.random() < delta * 0.012) this.#play('moo', entity, 0.35);
        break;
      }
      case 'crate':
        this.#thing(`crate${id}`, entity.goods === 'food' ? 'crate' : 'medicine', entity);
        break;
      case 'journey':
        break;
    }
  }

  #figure(id: number, create: () => AnyFigure): AnyFigure {
    let figure = this.#figures.get(id);
    if (!figure) {
      figure = create();
      this.#figures.set(id, figure);
      this.scene.add(figure.model.object);
    }
    return figure;
  }

  #showPioneer(
    id: number,
    pioneer: Pioneer,
    last: Entity | undefined,
    journey: Journey | undefined,
    delta: number,
  ): void {
    const { action, actionTicks, cause, eaten, x, z } = pioneer;
    const dead = action === 'dead';
    const figure = this.#figure(
      id,
      () => new PioneerFigure(this.#assets, pioneer),
    ) as PioneerFigure;
    const lost = dead && cause === 'river' && actionTicks > 60;
    const buried = dead && actionTicks >= BURIED_AFTER;
    figure.model.object.visible = !(eaten || lost || buried);
    if (eaten) this.#thing(`remains${id}`, 'remains', pioneer);
    else if (buried && !lost) this.#thing(`grave${id}`, 'grave', pioneer);
    if (last?.kind === 'pioneer') this.#reactPioneer(figure, pioneer, last, id, delta);
    else {
      this.#gore.scarAt(figure.model, pioneer.wound);
      if (dead) this.#gore.settlePioneer(figure.model, pioneer, id);
    }
    if (!figure.model.object.visible) return;

    figure.camping = journey?.phase === 'muster' || (journey !== undefined && isCamp(journey));
    const swimming = action === 'swept' || action === 'towed';
    figure.update(pioneer, this.#footing(x, z, swimming ? 1.35 : 1), delta);
    if (dead) return;
    if (swimming) this.#mark('drowning', pioneer);
    else if (pioneer.feral) this.#mark('desperate', pioneer);
    else if (pioneer.sick >= ILLNESS.shows) this.#mark('ill', pioneer);
    else if (pioneer.hunger >= 75 || pioneer.thirst >= 75) this.#mark('hungry', pioneer);
  }

  #mark(
    sign: Parameters<Markers['show']>[0],
    { x, z }: { x: number; z: number },
    height = 2.25,
  ): void {
    this.#markers.show(sign, x, this.#heightAt(x, z) + height, z);
  }

  #thing(key: string, part: string, { x, z }: { x: number; z: number }, turn = 0): THREE.Object3D {
    this.#used.add(key);
    let thing = this.#things.get(key);
    if (!thing) {
      thing = createProp(this.#assets, part);
      thing.rotation.y = turn || (x * 7 + z * 3) % 6;
      this.#things.set(key, thing);
      this.scene.add(thing);
    }
    thing.position.set(x, this.#heightAt(x, z), z);
    return thing;
  }

  #cleanUp(world: World): void {
    for (const [id, figure] of this.#figures) {
      if (world.has(id)) continue;
      figure.model.dispose();
      this.#figures.delete(id);
    }
    for (const [id, wagon] of this.#wagons) {
      if (world.has(id)) continue;
      wagon.dispose();
      this.#wagons.delete(id);
    }
    for (const [key, thing] of this.#things) {
      if (this.#used.has(key)) continue;
      thing.removeFromParent();
      this.#things.delete(key);
    }
  }

  #showJourney(journey: Journey, delta: number, time: number): void {
    const last = this.#before.get(JOURNEY);
    const { land } = this.#landView;
    journey.flags.forEach((flag, i) => {
      this.#thing(`flag${flag.x},${flag.z}`, 'flag', flag, Math.PI / 2 + i * 0.01);
    });
    if (last?.kind === 'journey' && journey.flags.length > last.flags.length) {
      const flag = journey.flags.at(-1);
      if (flag) this.#play('plant', flag, 0.9);
    }
    if (last?.kind === 'journey') {
      // Those that the wagons have reached go quietly.
      const lead = [...this.#before.values()].find((one) => one.kind === 'wagon' && one.slot === 0);
      const left = new Set(journey.flags.map(({ x, z }) => `${x},${z}`));
      for (const flag of last.flags) {
        if (left.has(`${flag.x},${flag.z}`) || lead?.kind !== 'wagon') continue;
        if (Math.hypot(lead.x - flag.x, lead.z - flag.z) > 6) this.#play('cut', flag, 0.7);
      }
    }
    land.ponds.forEach((pond, i) => {
      if (!hasTasted(journey, i)) return;
      const at = { x: pond.x - pond.radius - 1, z: pond.z };
      this.#thing(`sign${i}`, pond.bad ? 'sign_bad' : 'sign_good', at, -Math.PI / 2);
    });

    const burning = isCamp(journey) || journey.phase === 'muster';
    const { x, z } = journey.fire;
    const y = this.#heightAt(x, z);
    this.#campfire.visible = burning;
    this.#campfire.position.set(x, y, z);
    this.#fireLight.position.set(x, y + 1.3, z);
    const flicker = 0.85 + 0.1 * Math.sin(time * 13) + 0.05 * Math.sin(time * 31);
    this.#fireLight.intensity = burning ? (10 + this.#sky.darkness * 40) * flicker : 0;
    this.#sounds.loop('fire', { volume: burning ? 0.5 * this.#loudness({ x, z }, 25) : 0 });
    this.#puff += delta;
    if (!burning || this.#puff < 0.05) return;
    this.#puff = 0;
    this.#sparks.burst({
      ...{ at: { x, y: y + 0.25, z }, count: 2, size: 0.5, life: 0.6, speed: 0.4, spread: 0.25 },
      ...{ color: Math.random() < 0.5 ? '#ff7a1a' : '#ffb02e', gravity: -5 },
    });
    if (Math.random() < 0.3) {
      this.#dust.burst({
        ...{ at: { x, y: y + 1.4, z }, count: 1, size: 0.8, life: 4, speed: 0.2, gravity: -0.25 },
        ...{ color: '#a9a59c', drift: { x: 0.5, y: 0.9, z: 0.2 } },
      });
    }
  }

  // ---- What has just happened ----

  #reactPlayer(figure: PlayerFigure, now: Player, last: Player, own: boolean): void {
    if (now.cooldown > last.cooldown) {
      this.#gunfire(figure.muzzle, now);
      this.#splinter(now);
      if (own) this.#shoulder.shake(0.05);
    }
    if (now.reload > last.reload) this.#play('reload', now, 0.7);
    if (now.strike === 0 && last.strike > 0) this.#play('thump', now, 0.4);
    if (now.health < last.health) {
      figure.flash();
      this.#bleed(now, 1.1, 1);
      this.#play('hurt', now, 0.8);
      if (own) this.#shoulder.shake(0.25);
    }
    if (now.carry !== last.carry) this.#play('cut', now, 0.8);
    if (now.task !== 'none' && now.work % 20 === 4 && last.work % 20 === 3)
      this.#play('cut', now, 0.3);
    const { land } = this.#landView;
    const wet = waterDepth(land, now.x, now.z) > 0.15;
    if (wet !== waterDepth(land, last.x, last.z) > 0.15) this.#play('splash', now, 0.6);
    if (wet && Math.hypot(now.vx, now.vz) > 2 && Math.random() < 0.25) this.#spray(now);
  }

  #reactPioneer(
    figure: PioneerFigure,
    now: Pioneer,
    last: Pioneer,
    id: number,
    delta: number,
  ): void {
    const started = now.action !== last.action ? now.action : undefined;
    const lost = last.health - now.health;
    if (lost >= 10) {
      figure.flash();
      if (now.cause !== 'river') this.#wound(figure, now, last, 1.1, 1.4);
      this.#play(now.health === 0 ? 'scream' : 'hurt', now, 0.8);
    } else if (started === 'dead') {
      this.#play('hurt', now, 0.5);
    }
    if (started === 'dead') this.#gore.kill(figure.model, now, id);
    this.#reactToIllness(figure, now, last, delta);
    if (started === 'swept') {
      this.#play('scream', now, 0.8);
      this.#play('splash', now, 1);
    }
    if (now.action === 'swept' && Math.random() < 0.3) this.#spray(now);
    if (now.action === 'eat') {
      this.#gore.feast(figure.model, this.#figures.get(now.target)?.model, delta);
    } else if (last.action === 'eat' && !now.feral) {
      this.#play('burp', now, 1);
    }
    if (now.eaten && !last.eaten) {
      this.#gore.devour(new THREE.Vector3(now.x, this.#heightAt(now.x, now.z) + 0.3, now.z));
    }
    if (now.feral && !last.feral) this.#play('growl', now, 0.8);
    if (started === 'stunned') {
      this.#play('thump', now, 1);
      this.#gore.knockTeeth(figure.model);
    }
  }

  #reactToIllness(figure: PioneerFigure, now: Pioneer, last: Pioneer, delta: number): void {
    const { action, actionTicks } = now;
    if (action !== 'vomit' && action !== 'cough' && action !== 'squat') return;
    const { ticks } = ILLNESS[action];
    const started = action !== last.action;
    const sounds = { vomit: 'retch', cough: 'cough', squat: 'squits' } as const;
    if (started && action !== 'squat') this.#play(sounds[action], now, 0.9);
    const before = started ? 0 : last.actionTicks / ticks;
    const fraction = actionTicks / ticks;
    if (action === 'squat') {
      // After the grimace.
      if (before < 0.2 && fraction >= 0.2) this.#play(sounds.squat, now, 1);
      this.#gore.squat(figure.model, now, before, fraction, delta);
    } else if (action === 'cough') this.#gore.cough(figure.model, before, fraction);
    else this.#gore.throwUp(figure.model, now, before, fraction, delta);
  }

  #reactAnimal(figure: AnyFigure, now: Animal, last: Animal): void {
    if (now.health < last.health) {
      figure.flash();
      this.#wound(figure, now, last, 0.8, 1.2);
      this.#play('thump', now, 0.6);
    }
    if (now.mood === 'dead' && last.mood !== 'dead') {
      this.#gore.killAnimal(figure.model, now);
    }
    if (now.mood === 'dead' && now.meat < last.meat) {
      const y = this.#heightAt(now.x, now.z) + Math.min(0.5, SPECIES[now.species].height / 2);
      this.#gore.butcher(new THREE.Vector3(now.x, y, now.z), now.species);
    }
    if (now.bite > last.bite) this.#play('bite', now, 1);
    if (now.mood === 'hunt' && last.mood !== 'hunt') {
      this.#play(now.species === 'wolf' ? 'howl' : 'growl', now, 1);
    }
    if (now.species === 'snake' && now.mood !== 'dead' && Math.random() < 0.012) {
      this.#play('rattle', now, 0.7, 26);
    }
    if (now.species === 'bison' && now.mood === 'flee' && Math.random() < 0.25) {
      const at = { x: now.x, y: this.#heightAt(now.x, now.z) + 0.3, z: now.z };
      this.#dust.burst({
        at,
        color: '#a8906c',
        count: 1,
        size: 1.6,
        life: 1.4,
        speed: 0.6,
        gravity: -0.2,
      });
    }
  }

  #reactBandit(figure: BanditFigure, now: Bandit, last: Bandit, id: number): void {
    if (now.health < last.health) {
      figure.flash();
      this.#wound(figure, now, last, 1.1, 1.4);
      this.#play('hurt', now, 0.7);
    }
    if (now.action === 'dead' && last.action !== 'dead')
      this.#gore.killBandit(figure.model, now, id);
    const fired = last.action === 'aim' && now.action === 'approach';
    if (fired) this.#gunfire(figure.muzzle, now);
  }

  #gunfire(at: THREE.Vector3, from: { x: number; z: number }): void {
    this.#play('shot', from, 1, 160);
    this.#sparks.burst({
      at,
      color: '#ffc46a',
      count: 12,
      size: 0.3,
      life: 0.09,
      speed: 4,
      gravity: 0,
    });
    this.#dust.burst({
      at,
      color: '#c9c4b8',
      count: 7,
      size: 0.45,
      life: 1.1,
      speed: 0.7,
      gravity: -0.3,
    });
  }

  /** Where a bullet has hit a wagon or a wall. */
  #splinter({ x, y, z, yaw, pitch }: Player): void {
    const wagons = [...this.#before.values()].filter((one) => one.kind === 'wagon');
    const from = { x, y: y + 1.5, z };
    const level = Math.cos(pitch);
    const ray = { x: Math.sin(yaw) * level, y: Math.sin(pitch), z: Math.cos(yaw) * level };
    const { land } = this.#landView;
    const reach = bulletReach(land, wagons, from, ray, RIFLE.range) - 0.1;
    if (reach > RIFLE.range - 1) return;
    const at = { x: x + ray.x * reach, y: from.y + ray.y * reach, z: z + ray.z * reach };
    // Not behind a hill.
    if (at.y < this.#heightAt(at.x, at.z)) return;
    this.#dust.burst({
      ...{ at, color: '#b08a5c', count: 14, size: 0.22, life: 0.6, speed: 2.2, gravity: 5 },
    });
  }

  /** A new wound bleeds where the bullet went in; teeth and knives leave none. */
  #wound(
    { model }: AnyFigure,
    now: Pioneer | Bandit | Animal,
    { wound: old }: Pioneer | Bandit | Animal,
    height: number,
    amount: number,
  ): void {
    const { part, x, y, z } = now.wound;
    const isNew = part !== old.part || x !== old.x || y !== old.y || z !== old.z;
    const species = now.kind === 'animal' ? now.species : undefined;
    if (isNew && this.#gore.shootAt(model, now.wound, species)) return;
    this.#bleed(now, height, amount);
  }

  #bleed({ x, z }: { x: number; z: number }, height: number, amount: number): void {
    this.#gore.bleed({ x, y: this.#heightAt(x, z) + height, z }, amount);
  }

  #spray({ x, z }: { x: number; z: number }): void {
    const y = this.#heightAt(x, z) + waterDepth(this.#landView.land, x, z) + 0.1;
    this.#dust.burst({
      at: { x, y, z },
      color: '#e8f4f6',
      count: 2,
      size: 0.3,
      life: 0.5,
      speed: 1.4,
    });
  }

  // ---- Surroundings ----

  #snow(focus: THREE.Vector3Like, delta: number): void {
    const { from, to, t } = regionMix(focus.x);
    const cold = (from.name === 'mountains' ? 1 - t : 0) + (to.name === 'mountains' ? t : 0);
    if (Math.random() > cold * delta * 60) return;
    const at = { x: focus.x, y: focus.y + 5, z: focus.z };
    this.#dust.burst({
      ...{
        at,
        color: '#ffffff',
        count: 3,
        size: 0.09,
        life: 4,
        speed: 0.5,
        spread: 11,
        gravity: 0.1,
      },
      drift: { x: 0.8, y: -1.3, z: 0.4 },
    });
  }

  #hearSurroundings(player: Player): void {
    const { land } = this.#landView;
    const away = Math.min(
      ...land.rivers.map((river) => Math.abs(player.x - riverX(river, player.z)) - river.half),
    );
    this.#sounds.loop('river', { volume: 0.45 * Math.max(0, 1 - Math.max(0, away) / 45) });
    const night = this.#sky.darkness;
    this.#sounds.loop('wind', { volume: 0.16 + 0.12 * Math.min(1, player.x / 1000) });
    this.#sounds.loop('crickets', { volume: player.x < 950 || player.x > 1240 ? 0.14 * night : 0 });
    let herd = 0;
    for (const entity of this.#before.values()) {
      if (entity.kind !== 'animal' || entity.mood !== 'flee' || entity.species !== 'bison')
        continue;
      herd = Math.max(herd, this.#loudness(entity, 75));
    }
    this.#sounds.loop('hooves', { volume: 0.8 * herd });
  }

  #loudness({ x, z }: { x: number; z: number }, reach: number): number {
    const { position } = this.camera;
    return Math.max(0, 1 - Math.hypot(x - position.x, z - position.z) / reach) ** 1.5;
  }

  #play(name: SoundName, at: { x: number; z: number }, volume: number, reach = HEARING): void {
    const loudness = volume * this.#loudness(at, reach);
    if (loudness < 0.02) return;
    const side = new THREE.Vector3(at.x, this.camera.position.y, at.z);
    side.applyMatrix4(this.camera.matrixWorldInverse).normalize();
    this.#sounds.play(name, { volume: loudness, pan: side.x * 0.7 });
  }
}
