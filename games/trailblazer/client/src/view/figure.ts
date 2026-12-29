import { AnimatedModel, getPart, retarget } from '@peer/engine';
import * as THREE from 'three';
import {
  type Animal,
  type Bandit,
  BUTT,
  EAT_TICKS,
  ILLNESS,
  KNIFE,
  PIONEER,
  type Pioneer,
  PLAYER,
  type Player,
  RIFLE,
} from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';
import { swellingOf } from './gore.ts';

const SCOUTS = 6;
const BANDITS = 3;
const FLASH_SECONDS = 0.14;

export interface Footing {
  y: number;
  /** Depth of the water. */
  depth: number;
}

/** One person or animal in the picture. How fast it walks follows from where it is drawn. */
abstract class Figure<T extends { x: number; z: number; yaw: number }> {
  readonly model: AnimatedModel;
  /** Negative when going backwards. */
  protected speed = 0;
  #yaw: number;
  #flash = 0;
  #seen = false;

  constructor(model: AnimatedModel, { yaw }: T) {
    this.model = model;
    this.#yaw = yaw;
  }

  flash(): void {
    this.#flash = FLASH_SECONDS;
  }

  update(entity: T, footing: Footing, delta: number): void {
    const { object } = this.model;
    const [x, z] = [entity.x - object.position.x, entity.z - object.position.z];
    const moved = Math.hypot(x, z);
    if (this.#seen && delta > 0 && moved < 3) {
      const ahead = x * Math.sin(this.#yaw) + z * Math.cos(this.#yaw);
      const speed = (ahead < moved * -0.4 ? -moved : moved) / delta;
      this.speed += (speed - this.speed) * Math.min(1, delta * 9);
    }
    this.#seen = true;
    const turn = entity.yaw - this.#yaw;
    this.#yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-delta * 14));
    object.position.set(entity.x, footing.y, entity.z);
    object.rotation.set(0, this.#yaw, 0);
    this.animate(entity, footing);
    this.model.update(delta);

    this.#flash = Math.max(0, this.#flash - delta);
    const aura = this.aura(entity);
    if (this.#flash > 0) this.model.glow('#ffffff', 0.45);
    else if (aura) this.model.glow(aura, 0.22);
    else this.model.glow('#000000', 0);
  }

  protected abstract animate(entity: T, footing: Footing): void;
  protected aura(_entity: T): string | undefined {
    return undefined;
  }
}

/**
 * How fast somebody of average size gets ahead in each of the clips, in metres per second: the length
 * of a stride and of the clip, as in tools/blender/motions.py and assets/characters.py. At any other
 * speed they play faster or slower, or the feet would slide.
 */
export const GAITS = {
  walk: 1.65,
  jog: (2 * 30) / 22,
  run: (2.6 * 30) / 18,
  weary: (1.45 * 30) / 36,
  panic: (2.4 * 30) / 17,
  stalk: (2.4 * 30) / 18,
  rifle_walk: 1.65,
  rifle_run: (2.6 * 30) / 18,
  rifle_sprint: (3.8 * 30) / 14,
  aim_walk: (1.35 * 30) / 28,
} as const;

type Person = ReturnType<typeof retarget>;
const fitted = new WeakMap<GameAssets, Map<string, Person>>();

/** One of the people, with the clips that all of them share. */
function createPerson(assets: GameAssets, who: `${'pioneer' | 'scout' | 'bandit'}_${number}`) {
  const known = fitted.get(assets) ?? new Map<string, Person>();
  fitted.set(assets, known);
  let person = known.get(who);
  if (!person) {
    const model = assets[who];
    if (!model) throw new Error(`Nobody is called ${who}`);
    person = retarget(model, assets.moves, 'hips');
    known.set(who, person);
  }
  return new AnimatedModel(person);
}

/** People, whose steps are as long as their legs. */
abstract class PersonFigure<T extends { x: number; z: number; yaw: number }> extends Figure<T> {
  readonly #size: number;

  constructor(assets: GameAssets, model: AnimatedModel, entity: T) {
    super(model, entity);
    const average = assets.moves.scene.getObjectByName('hips')?.position.y ?? 1;
    this.#size = model.part('hips').position.y / average;
  }

  protected go(gait: keyof typeof GAITS): void {
    this.model.play(gait, this.speed / (GAITS[gait] * this.#size), 0.2);
  }
}

/** Something from props.glb, ready to be put into a hand. */
export function createProp(assets: GameAssets, name: string): THREE.Object3D {
  const prop = getPart(assets.props, name).clone();
  prop.position.set(0, 0, 0);
  prop.traverse((child) => {
    child.castShadow = child instanceof THREE.Mesh;
  });
  return prop;
}

function giveTo(model: AnimatedModel, prop: THREE.Object3D): void {
  // Across the palm: forward when the arm hangs down.
  prop.rotation.x = Math.PI / 2;
  prop.rotation.y = Math.PI;
  prop.position.y = -0.075;
  model.part('hand_R').add(prop);
}

export class PlayerFigure extends PersonFigure<Player> {
  readonly #meat: THREE.Object3D;
  readonly #rifle: THREE.Object3D;

  constructor(assets: GameAssets, player: Player, id: number) {
    const model = createPerson(assets, `scout_${(id - 1) % SCOUTS}`);
    super(assets, model, player);
    this.#rifle = createProp(assets, 'rifle');
    giveTo(model, this.#rifle);
    this.#meat = createProp(assets, 'meat');
    this.#meat.position.set(0, 0.3, -0.3);
    model.part('spine').add(this.#meat);
  }

  get muzzle(): THREE.Vector3 {
    return this.#rifle.localToWorld(new THREE.Vector3(0, 1.08, 0));
  }

  protected animate(player: Player, { depth }: Footing): void {
    const { model, speed } = this;
    this.#meat.visible = player.carry > 0;
    this.#meat.scale.setScalar(0.5 + player.carry / 160);
    if (player.down > 0) return model.pose('dead', player.down / 26);
    if (depth > PLAYER.swimDepth) return model.play('swept', 0.7);
    if (player.strike > 0) return model.pose('strike', player.strike / BUTT.ticks);
    if (player.task !== 'none' && player.work > 1) return model.play('work');
    const since = RIFLE.cooldownTicks - player.cooldown;
    if (player.cooldown > 0 && since < 12) return model.pose('shoot', since / 12, 0.03);
    if (player.reload > 0) return model.pose('reload', 1 - player.reload / RIFLE.reloadTicks, 0.1);
    const pace = Math.abs(speed);
    if (player.aiming) return pace > 0.4 ? this.go('aim_walk') : model.play('aim_idle');
    if (pace < 0.4) return model.play('rifle_idle');
    this.go(pace > 6 ? 'rifle_sprint' : pace > 2.6 ? 'rifle_run' : 'rifle_walk');
  }
}

export class PioneerFigure extends PersonFigure<Pioneer> {
  readonly #knife: THREE.Object3D;
  /** Somebody's. */
  readonly #snack: THREE.Object3D;
  readonly #phase = Math.random() * 0.3;
  /** Around the fire people sit down. */
  camping = false;

  constructor(assets: GameAssets, pioneer: Pioneer) {
    const model = createPerson(assets, `pioneer_${pioneer.slot}`);
    super(assets, model, pioneer);
    this.#knife = createProp(assets, 'knife');
    giveTo(model, this.#knife);
    this.#snack = getPart(assets.gore, 'bone').clone();
    giveTo(model, this.#snack);
  }

  protected override aura({ feral }: Pioneer): string | undefined {
    return feral ? '#ff1c10' : undefined;
  }

  protected animate(pioneer: Pioneer): void {
    const { model } = this;
    const speed = Math.abs(this.speed);
    const { action, actionTicks, feral, sick, hunger, thirst } = pioneer;
    this.#knife.visible = (feral && action !== 'eat') || action === 'stab';
    this.#snack.visible = action === 'eat';
    model.tint(complexionOf(pioneer));
    const head = model.part('head');
    // Unless it is gone.
    if (head.scale.x > 0.01) head.scale.setScalar(swellingOf(pioneer));
    if (action === 'dead' || action === 'stunned') return model.pose('dead', actionTicks / 24);
    if (action === 'stab') return model.pose('stab', actionTicks / KNIFE.ticks);
    if (action === 'eat') return model.play('eat', EAT_TICKS / 100);
    if (action === 'drink') return model.play('drink');
    if (action === 'vomit') return model.pose('vomit', actionTicks / ILLNESS.vomit.ticks, 0.12);
    if (action === 'squat') return model.pose('squat', actionTicks / ILLNESS.squat.ticks, 0.15);
    if (action === 'cough') return model.pose('cough', actionTicks / ILLNESS.cough.ticks, 0.1);
    if (action === 'swept' || action === 'towed') return model.play('swept');
    // Not all in step.
    if (speed < 0.35) return model.play(this.camping ? 'sit' : 'idle', 0.85 + this.#phase);
    if (speed > 3.55) return this.go(feral ? 'stalk' : 'panic');
    const weak = sick >= 40 || hunger >= 85 || thirst >= 85;
    this.go(weak ? 'weary' : speed > 2.8 ? 'jog' : 'walk');
  }
}

/** Green around the gills, or red around the mouth and everywhere else. */
function complexionOf({ sick, tasted, cause }: Pioneer): string {
  if (cause === 'cold') return '#9cc4ff';
  if (tasted) return '#ffb3a4';
  return sick >= 60 ? '#bfe67a' : sick >= 30 ? '#d8efae' : '#ffffff';
}

export class BanditFigure extends PersonFigure<Bandit> {
  readonly #rifle: THREE.Object3D;

  constructor(assets: GameAssets, bandit: Bandit, id: number) {
    const model = createPerson(assets, `bandit_${id % BANDITS}`);
    super(assets, model, bandit);
    this.#rifle = createProp(assets, 'rifle');
    giveTo(model, this.#rifle);
  }

  get muzzle(): THREE.Vector3 {
    return this.#rifle.localToWorld(new THREE.Vector3(0, 1.08, 0));
  }

  protected animate({ action, actionTicks }: Bandit): void {
    const { model, speed } = this;
    if (action === 'dead') return model.pose('dead', actionTicks / 24);
    if (action === 'loot') return model.play('work');
    if (action === 'aim') return model.play('aim_idle');
    if (speed < 0.4) return model.play('rifle_idle');
    this.go(speed > 2.6 ? 'rifle_run' : 'rifle_walk');
  }
}

/** Metres in one round of the clip `walk`, as in assets/animals.py. */
const STRIDES = { rabbit: 0.6, deer: 1.2, bison: 1.3, wolf: 1.5, bear: 1.3, snake: 1 };

export class AnimalFigure extends Figure<Animal> {
  constructor(assets: GameAssets, animal: Animal) {
    super(new AnimatedModel(assets[animal.species]), animal);
  }

  protected animate({ species, mood, moodTicks, bite }: Animal): void {
    const { model, speed } = this;
    if (mood === 'dead') return model.pose('dead', moodTicks / 20);
    // The bite has just happened: the clip goes on from there.
    if (mood === 'hunt' && bite > 16) return model.pose('attack', 0.45 + (32 - bite) / 32);
    if (species === 'snake' && bite > 40) return model.pose('attack', 0.45 + (60 - bite) / 36);
    if (species === 'snake' || speed < 0.25) return model.play('idle');
    const running = speed > (species === 'wolf' ? 4.2 : 3);
    if (running) return model.play('run', speed / 7.5);
    model.play('walk', speed / STRIDES[species]);
  }
}

/** Until then, a dead pioneer lies there; then somebody has dug a grave. */
export const BURIED_AFTER = PIONEER.freshTicks;
