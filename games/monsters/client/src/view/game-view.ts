import {
  AnimatedModel,
  type Fluid,
  Gore,
  middleOf,
  Particles,
  type Sounds,
  type View,
} from '@peer/engine';
import * as THREE from 'three';
import {
  type Entity,
  type Fighter,
  type Item,
  LEVEL,
  STAGE,
  type Stage,
  type Villager,
  WAVES,
  type Weapon,
  type World,
} from '../../../rules/index.ts';
import type { GameAssets, SoundName } from '../manifest.ts';
import { Actor, createEverybody, createPerson, createWeapon } from './actor.ts';
import { comeApart, endOf } from './deaths.ts';
import { buildVillage, lampPositions } from './village.ts';

/** Real lights are expensive, so a few of them move to wherever there is fire. */
const FIRE_LIGHTS = 5;
const CAMERA = { height: 3.9, distance: 12.8, target: 2.3 };
const HEAVY_BLOW = 20;
/** The village had cabbage soup. */
const SOUP: Fluid = ['#8f8a22', '#a8a03a', '#7f9a3a'];
/** What runs in monsters. */
const ICHOR: Fluid = ['#6fae2a', '#4f8f24', '#a4d94a'];
/** Blood does not shine at night. */
const DARKNESS = 0.4;
/** After so many ticks, whoever died did so before we came. */
const OLD_NEWS = 15;

/** From the grip of a pitchfork to its points. */
const FORK = 1.43;
const UP = new THREE.Vector3(0, 1, 0);

const isLimb = (weapon: Weapon) => weapon === 'arm' || weapon === 'leg';

/**
 * Draws the world and lets it be heard. What happened is worked out by comparing each entity
 * with the frame before, so the rules do not have to announce anything.
 */
export class GameView implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(36, 1, 0.5, 120);
  readonly #assets: GameAssets;
  readonly #sounds: Sounds<SoundName>;
  readonly #getWorld: () => { world: World; playerId: number };
  readonly #village: ReturnType<typeof buildVillage>;
  readonly #particles = new Particles();
  readonly #smoke = new Particles(300, 'smoke');
  readonly #red: Gore;
  readonly #green: Gore;
  readonly #moon = new THREE.DirectionalLight('#a9bcff', 2.4);
  readonly #fireLights: THREE.PointLight[] = [];
  readonly #sky: THREE.Mesh;
  readonly #actors = new Map<number, Actor>();
  /** Bodies that the rules have forgotten already. */
  #sinking: Actor[] = [];
  readonly #items = new Map<number, THREE.Object3D>();
  #before: World = new Map();
  #cameraX: number = LEVEL.start + 5;
  #shake = 0;
  #flameTimer = 0;

  constructor(
    assets: GameAssets,
    sounds: Sounds<SoundName>,
    getWorld: () => { world: World; playerId: number },
  ) {
    this.#assets = assets;
    this.#sounds = sounds;
    this.#getWorld = getWorld;
    this.#village = buildVillage(assets);
    const play = (sound: SoundName, at: THREE.Vector3Like, volume: number) =>
      this.#play(sound, at.x, volume);
    const heightAt = () => 0;
    this.#red = new Gore({ parts: assets.gore, heightAt, play });
    this.#green = new Gore({
      ...{ parts: assets.ichor, heightAt, play, blood: ICHOR, hole: '#1d4a10', capacity: 0.4 },
      ...{ gut: ['#9ad08a', '#4f8f56'], size: 1.2, build: 1.25 },
    });
    this.#smoke.brightness = 0.35;

    this.scene.fog = new THREE.Fog('#2d2a40', 22, 60);
    this.scene.add(new THREE.HemisphereLight('#7f8fd0', '#2a2430', 1.5));
    this.#moon.castShadow = true;
    this.#moon.shadow.mapSize.set(2048, 1024);
    this.#moon.shadow.normalBias = 0.03;
    Object.assign(this.#moon.shadow.camera, { left: -17, right: 17, top: 12, bottom: -8, far: 50 });
    this.scene.add(this.#moon, this.#moon.target);
    // From the camera's side, so that faces are never lost in the dark.
    const front = new THREE.DirectionalLight('#ffe9c9', 1.1);
    front.position.set(-3, 4, 10);
    this.scene.add(front);
    for (let i = 0; i < FIRE_LIGHTS; i++) {
      const light = new THREE.PointLight('#ff8a35', 0, 9, 1.6);
      this.#fireLights.push(light);
      this.scene.add(light);
    }
    this.#sky = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 30),
      new THREE.MeshBasicMaterial({ map: assets.sky, fog: false, toneMapped: false }),
    );
    this.scene.add(this.#sky, this.#village.object, this.#particles.object, this.#smoke.object);
    this.scene.add(this.#red.object, this.#green.object);
  }

  rehearse(): THREE.Object3D {
    const group = new THREE.Group();
    for (const model of createEverybody(this.#assets)) {
      model.prepareHits();
      group.add(model.object);
    }
    const { gore, ichor } = this.#assets;
    for (const { scene } of [gore, ichor]) {
      group.add(new AnimatedModel({ scene, animations: [] }).object);
    }
    for (const weapon of ['club', 'pitchfork', 'torch', 'arm', 'leg'] as const) {
      group.add(createWeapon(this.#assets, weapon));
    }
    const villager = createPerson(this.#assets, 'villager_0').model;
    const monster = createPerson(this.#assets, 'monster_0').model;
    group.add(villager.object, this.#red.rehearse(villager));
    group.add(monster.object, this.#green.rehearse(monster));
    return group;
  }

  update(delta: number, time: number): void {
    const { world, playerId } = this.#getWorld();
    for (const [id, entity] of world) {
      const before = this.#before.get(id);
      if (entity.kind === 'monster' || entity.kind === 'villager') {
        this.#showFighter(id, entity, before, delta);
      } else if (entity.kind === 'item') {
        this.#showItem(id, entity, before === undefined && this.#before.size > 0, time);
      } else if (before?.kind === 'stage') {
        this.#followStage(entity, before);
      }
    }
    this.#letLie(world);
    for (const [id, actor] of this.#actors) {
      if (world.has(id)) continue;
      const last = this.#before.get(id);
      if (last?.kind === 'villager' && last.action === 'ko') this.#sinking.push(actor);
      else actor.model.dispose();
      this.#actors.delete(id);
    }
    this.#sinking = this.#sinking.filter((actor) => {
      if (actor.sink(delta)) return true;
      actor.model.dispose();
      return false;
    });
    for (const [id, item] of this.#items) {
      if (world.has(id)) continue;
      this.#pullOut(world, this.#before.get(id));
      item.removeFromParent();
      this.#items.delete(id);
    }
    this.#before = world;

    this.#moveCamera(world, playerId, delta);
    this.#burn(world, delta, time);
    this.#village.update(time);
    this.#heat(delta);
    this.#particles.update(delta);
    this.#smoke.update(delta);
    this.#red.update(delta, DARKNESS);
    this.#green.update(delta, DARKNESS);
  }

  // ---- Fighters and items ----

  #showFighter(id: number, fighter: Fighter, before: Entity | undefined, delta: number): void {
    let actor = this.#actors.get(id);
    const last = before?.kind === fighter.kind ? (before as Fighter) : undefined;
    const isDown = fighter.action === 'ko';
    if (actor && last?.action === 'ko' && !isDown) {
      // Somebody has sewn it together again.
      actor.model.dispose();
      actor = undefined;
    }
    const isNew = !actor;
    if (!actor) {
      actor = new Actor(this.#assets, fighter, id);
      this.#actors.set(id, actor);
      this.scene.add(actor.model.object);
    }
    if (last) this.#react(actor, fighter, last);
    actor.update(fighter, delta);
    if (isDown && (isNew || last?.action !== 'ko')) this.#comeApart(id, actor, fighter);
    if (fighter.kind === 'villager' && fighter.action === 'vomit') {
      const { before: from, now } = actor.progress;
      this.#red.vomit(actor.model, SOUP, ['carrot', 'chunk'], from, now, delta);
    }
    if (actor.charred && fighter.actionTicks < 90 && Math.random() < delta * 14) {
      const at = middleOf(actor.model);
      this.#smoke.burst({
        ...{ at, color: '#3a3436', count: 1, size: 0.5, life: 1.6, speed: 0.15, gravity: -0.5 },
        ...{ drift: { x: 0.1, y: 0.7, z: 0 }, spread: 0.3 },
      });
    }
  }

  /** Those who are held lie in hands, wherever these are in the present pose. A pitchfork can hold two. */
  #letLie(world: World): void {
    for (const [id, entity] of world) {
      if (entity.kind === 'item' && entity.second !== 0) {
        const second = this.#actors.get(entity.second);
        if (second) this.#actors.get(entity.victim)?.leanOn(second);
      }
      if (entity.kind !== 'villager' || entity.action !== 'held') continue;
      const holder = this.#actors.get(entity.holder);
      if (holder) this.#actors.get(id)?.lieIn(holder);
    }
  }

  // ---- Blood ----

  #comeApart(id: number, actor: Actor, fighter: Fighter): void {
    const { model } = actor;
    model.object.updateMatrixWorld(true);
    const villager = fighter.kind === 'villager';
    const gore = villager ? this.#red : this.#green;
    const wounds = villager ? endOf(fighter.cause, id) : comeApart(id);
    actor.charred = villager && (fighter.cause === 'burn' || fighter.cause === 'torch');
    if (fighter.actionTicks > OLD_NEWS) return gore.settle(model, wounds);
    if (villager && (fighter.cause === 'pitchfork' || fighter.cause === 'impaled'))
      this.#pierce(gore, actor, fighter);
    if (villager && (fighter.cause === 'armless' || fighter.cause === 'legless')) {
      // What came off does not fly away: somebody holds it.
      gore.settle(model, wounds);
      gore.maim(model, { ...wounds, off: [] });
    } else {
      gore.maim(model, wounds);
    }
    // Without a head nobody screams.
    const quiet = wounds.pops || wounds.off.includes('head');
    if (!quiet) this.#play(villager ? 'scream' : 'roar', fighter.x, 0.8);
  }

  /** Holes where the tines went in. */
  #pierce(gore: Gore, { model }: Actor, { right }: Fighter): void {
    model.object.updateMatrixWorld(true);
    const chest = middleOf(model);
    // Everybody faces what hits them.
    const way = new THREE.Vector3(right ? -1 : 1, 0, -0.35).normalize();
    for (const y of [0.02, 0.16]) {
      const from = chest.clone().addScaledVector(way, -1.5);
      from.y += y;
      const hit = model.hit(new THREE.Ray(from, way), 0.06);
      if (hit) gore.shoot(model, hit);
    }
  }

  /** Hurt, but still there. */
  #injure(actor: Actor, now: Fighter, lost: number, weapon: Villager['weapon'] | undefined): void {
    const gore = now.kind === 'villager' ? this.#red : this.#green;
    const at = middleOf(actor.model);
    if (weapon === 'pitchfork') return this.#pierce(gore, actor, now);
    gore.bleed({ ...at, y: at.y + 0.35 }, Math.min(1.2, lost / 30), {
      x: now.x + (now.right ? 1 : -1),
      z: now.z - 0.2,
    });
    if (now.kind === 'villager' && weapon !== 'torch' && Math.random() < 0.6) {
      gore.knockTeeth(actor.model);
    }
  }

  /** What the closest of the others is holding, who has probably just used it. */
  #weaponAgainst({ kind, x, z }: Fighter): Villager['weapon'] | undefined {
    let best: Fighter | undefined;
    const far = (one: Fighter) => Math.hypot(one.x - x, one.z - z);
    for (const other of this.#before.values()) {
      if (other.kind === kind || (other.kind !== 'monster' && other.kind !== 'villager')) continue;
      if (kind === 'monster' && !['stab', 'swing', 'punch1'].includes(other.action)) continue;
      if (far(other) < 4 && (!best || far(other) < far(best))) best = other;
    }
    return best && (best.action === 'stab' || best.action === 'swing') ? best.weapon : undefined;
  }

  #showItem(id: number, item: Item, isNew: boolean, time: number): void {
    if (item.weapon === 'none') return;
    let object = this.#items.get(id);
    if (!object) {
      object = createWeapon(this.#assets, item.weapon, item.limbOf);
      this.#items.set(id, object);
      this.scene.add(object);
      if (isNew && (item.thrower === 0 || item.weapon !== 'pitchfork')) {
        this.#play('clatter', item.x, 0.5);
      }
    }
    if (item.weapon === 'pitchfork' && (item.stuck || item.thrower !== 0)) {
      return this.#showSpear(object, item, time);
    }
    if (object.parent !== this.scene) {
      this.scene.add(object);
      object.scale.setScalar(1);
    }
    const flying = item.y > 0;
    object.position.set(item.x, item.y + 0.08, item.z);
    object.rotation.set(flying ? 0 : Math.PI / 2, 0, flying ? -time * 18 : 0.9);
  }

  /** Points first, until they are in something. */
  #showSpear(object: THREE.Object3D, item: Item, time: number): void {
    const { userData } = object;
    const ahead = item.right ? 1 : -1;
    if (!item.stuck) {
      object.position.set(item.x - ahead * 0.3, item.y, item.z);
      object.quaternion.setFromUnitVectors(
        UP,
        new THREE.Vector3(item.vx, item.vy, item.vz).normalize(),
      );
      userData.flew = true;
      return;
    }
    if (userData.flew) {
      userData.flew = false;
      userData.since = time;
      if (item.victim === 0) this.#play('slam', item.x, 0.35);
    }
    // The handle goes on trembling for a moment.
    const age = time - (userData.since ?? Number.NEGATIVE_INFINITY);
    const quiver = 0.13 * Math.exp(-age * 5) * Math.sin(age * 55);
    const victim = this.#actors.get(item.victim);
    if (victim) return victim.impale(object, quiver, item.second !== 0);
    const way = new THREE.Vector3(ahead * 0.72, -0.7, -0.12).normalize();
    object.position.set(item.x + ahead * 0.7, 0.14, item.z).addScaledVector(way, 0.3 - FORK);
    object.quaternion.setFromUnitVectors(UP, way);
    object.rotateX(quiver);
  }

  /** Whoever wants the pitchfork back gets some more with it. */
  #pullOut(world: World, item: Entity | undefined): void {
    if (item?.kind !== 'item' || item.victim === 0 || !world.has(item.victim)) return;
    for (const id of [item.victim, item.second]) {
      const body = this.#actors.get(id);
      if (!body) continue;
      const at = middleOf(body.model);
      this.#red.bleed(at, 1.2);
      this.#red.throwBits(['gut_rope', 'chunk', 'chunk'], at, 3.5, 1);
      this.#play('squelch', at.x, 1);
    }
  }

  /** Sound, sparks and shaking for whatever has just happened to a fighter. */
  #react(actor: Actor, now: Fighter, before: Fighter): void {
    const started = now.action !== before.action ? now.action : undefined;
    const lost = before.health - now.health;
    const villager = now.kind === 'villager';

    if (started) {
      if (['punch1', 'punch2', 'smash', 'swing', 'stab', 'throw'].includes(started)) {
        this.#play('whoosh', now.x, villager ? 0.3 : 0.7);
        if (villager && Math.random() < 0.4) this.#shout(now.x);
        if (started === 'smash' || started === 'throw') this.#play('groan', now.x, 0.5);
      } else if (started === 'land') {
        this.#play('slam', now.x);
        this.#shake = 0.35;
        const dust = { color: '#8d8594', count: 40, size: 0.6, life: 0.7, speed: 4.5 };
        this.#smoke.burst({ ...dust, at: { x: now.x, y: 0.15, z: now.z }, gravity: 0 });
      } else if (started === 'held' || (started === 'thrown' && villager)) {
        this.#play('scream', now.x, 0.7);
      } else if (started === 'tear' || started === 'rip') {
        this.#play('roar', now.x, 0.7);
      } else if (started === 'vomit') {
        this.#play('retch', now.x, 0.8);
      }
    }
    if (lost > 0 && now.burning > 0 && lost <= 5 && before.burning > now.burning) return; // just fire
    if (lost > 0) {
      actor.flash();
      const heavy = lost >= HEAVY_BLOW;
      this.#play('punch', now.x, heavy ? 1 : 0.7);
      if (heavy) this.#shake = Math.max(this.#shake, 0.16);
      if (villager && Math.random() < 0.5) this.#shout(now.x);
      if (!villager) this.#play('groan', now.x, 0.35);
      if (started !== 'ko') this.#injure(actor, now, lost, this.#weaponAgainst(now));
    }
    if (now.action === 'swing' && now.weapon === 'none' && isLimb(before.weapon)) {
      this.#shatter(actor);
    }
    if (now.burning > before.burning) this.#play('ignite', now.x, 0.8);
    if (before.weapon === 'none' && now.weapon !== 'none' && !isLimb(now.weapon))
      this.#play('pickup', now.x, 0.8);
  }

  /** A limb does not last as long as a club. */
  #shatter({ model }: Actor): void {
    const at = model.part('hand_R').getWorldPosition(new THREE.Vector3());
    this.#red.bleed(at, 0.5);
    this.#red.throwBits(['bone', 'bone', 'chunk', 'chunk', 'chunk'], at, 4, 1);
    this.#play('crunch', at.x, 0.9);
  }

  #followStage(now: Stage, before: Stage): void {
    if (now.phase === before.phase) return;
    if (now.phase === 'go' && before.phase !== 'fight') {
      this.#red.clear();
      this.#green.clear();
    }
    if (now.phase === 'fight') this.#sounds.play('bell', { volume: 0.7, vary: 0 });
    if (now.phase === 'won') this.#sounds.play('roar', { vary: 0 });
  }

  // ---- Surroundings ----

  #moveCamera(world: World, playerId: number, delta: number): void {
    const own = world.get(playerId);
    const stage = world.get(STAGE);
    let goal = own?.kind === 'monster' ? own.x : LEVEL.start + 5;
    const wave = stage?.kind === 'stage' && stage.phase === 'fight' ? WAVES[stage.wave] : undefined;
    // Show the whole fight, or look a little ahead.
    if (wave && Math.abs(goal - wave.x) < 12) goal = THREE.MathUtils.lerp(wave.x, goal, 0.45);
    else goal += 2;
    goal = THREE.MathUtils.clamp(goal, 6, LEVEL.length - 4);
    const jump = Math.abs(goal - this.#cameraX) > 25;
    this.#cameraX += (goal - this.#cameraX) * (jump ? 1 : 1 - Math.exp(-delta * 3.5));

    this.#shake *= Math.exp(-delta * 9);
    const shake = () => (Math.random() - 0.5) * this.#shake;
    // On narrow screens, step back so that there is still enough street to see.
    const distance = CAMERA.distance * Math.max(1, 1.35 / this.camera.aspect);
    this.camera.position.set(this.#cameraX + shake(), CAMERA.height + shake(), distance);
    this.camera.lookAt(this.#cameraX, CAMERA.target, 0);
    // Far away, so it hardly moves.
    this.#sky.position.set(this.#cameraX * 0.93 + 3, 9, -48);
    this.#moon.target.position.set(this.#cameraX, 0, 0);
    this.#moon.position.set(this.#cameraX + 9, 17, 12);
  }

  /** It is a cold night, and somebody is still cooking soup. */
  #heat(delta: number): void {
    for (const at of this.#village.chimneys) {
      if (Math.abs(at.x - this.#cameraX) > 16 || Math.random() > delta * 5) continue;
      this.#smoke.burst({
        ...{ at, color: '#8a8698', count: 1, size: 0.7, life: 4, speed: 0.12, gravity: -0.05 },
        ...{ drift: { x: 0.35, y: 0.7, z: 0 }, spread: 0.12 },
      });
    }
  }

  /** Flames for torches and everybody who burns, and light for the closest of them. */
  #burn(world: World, delta: number, time: number): void {
    const fires: { at: THREE.Vector3; size: number }[] = [];
    for (const [id, entity] of world) {
      if (entity.kind === 'item' && entity.weapon === 'torch') {
        fires.push({ at: new THREE.Vector3(entity.x, entity.y + 0.2, entity.z), size: 0.5 });
      } else if (entity.kind === 'monster' || entity.kind === 'villager') {
        const flame = this.#actors.get(id)?.flame;
        if (flame) fires.push({ at: flame, size: 0.6 });
        if (entity.burning === 0) continue;
        fires.push({ at: new THREE.Vector3(entity.x, entity.y + 0.9, entity.z + 0.2), size: 1.2 });
      }
    }
    this.#flameTimer += delta;
    if (this.#flameTimer > 0.035) {
      this.#flameTimer = 0;
      for (const { at, size } of fires) {
        this.#particles.burst({
          ...{ at, count: Math.ceil(size * 2), size: 0.34 * size, life: 0.45, speed: 0.4 },
          ...{ color: Math.random() < 0.5 ? '#ff7a1a' : '#ffb02e', spread: size * 0.22 },
          ...{ gravity: -5, drift: { x: 0, y: 0.8, z: 0 } },
        });
      }
    }

    const distance = ({ at }: { at: THREE.Vector3 }) => Math.abs(at.x - this.#cameraX);
    const lights = [...fires, ...lampPositions.map((at) => ({ at, size: 0.8 }))]
      .filter((light) => distance(light) < 14)
      .sort((a, b) => distance(a) - distance(b));
    this.#fireLights.forEach((light, i) => {
      const source = lights[i];
      light.intensity = source ? 22 * source.size * (0.85 + 0.15 * Math.sin(time * 17 + i * 5)) : 0;
      if (source) light.position.copy(source.at).add({ x: 0, y: 0.2, z: 0.4 } as THREE.Vector3);
    });
    const near = fires.filter((fire) => distance(fire) < 12).length;
    this.#sounds.loop('fire', { volume: Math.min(0.5, near * 0.14) });
  }

  #play(name: SoundName, x: number, volume = 1): void {
    const away = (x - this.#cameraX) / 10;
    if (Math.abs(away) < 2) this.#sounds.play(name, { volume, pan: away * 0.7 });
  }

  #shout(x: number): void {
    this.#play(Math.random() < 0.5 ? 'shout1' : 'shout2', x, 0.45);
  }
}
