import { AnimatedModel, getPart, retarget } from '@peer/engine';
import * as THREE from 'three';
import { type Fighter, LOOKS, moveOf, type Weapon } from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';
import { MONSTERS, monsterOf } from '../names.ts';

type Fitted = ReturnType<typeof retarget> & { size: number };
type Who = `monster_${number}` | `villager_${number}`;
const fitted = new WeakMap<GameAssets, Map<Who, Fitted>>();

/** Somebody with the clips that everybody shares. `size` is compared to whom they were made for. */
export function createPerson(assets: GameAssets, who: Who): { model: AnimatedModel; size: number } {
  const known = fitted.get(assets) ?? new Map<Who, Fitted>();
  fitted.set(assets, known);
  let person = known.get(who);
  if (!person) {
    const model = assets[who as keyof GameAssets];
    if (!model || !('scene' in model)) throw new Error(`Nobody is called ${who}`);
    const hips = ({ scene }: typeof model) => scene.getObjectByName('hips')?.position.y ?? 1;
    person = { ...retarget(model, assets.moves, 'hips'), size: hips(model) / hips(assets.moves) };
    known.set(who, person);
  }
  return { model: new AnimatedModel(person, { waist: 'spine' }), size: person.size };
}

/** One of each, as fitting the clips takes a moment, which should not be one in a fight. */
export const createEverybody = (assets: GameAssets): AnimatedModel[] => [
  ...MONSTERS.map((_, i) => createPerson(assets, `monster_${i}`).model),
  ...Array.from({ length: LOOKS }, (_, look) => createPerson(assets, `villager_${look}`).model),
];

/** Actions without a fixed length in the rules: how long their clips take, in ticks. */
const CLIP_TICKS = { ko: 28, thrown: 22, slam: 8 } as Record<string, number>;
/** How the mob carries things, whatever its legs do. */
const HOLDS = {
  ...{ none: 'fists', pitchfork: 'fork', club: 'club', torch: 'torch', arm: 'club', leg: 'club' },
} as const;
const FLASH_SECONDS = 0.12;
/** How far apart two are who are on the same pitchfork. */
const BETWEEN = 0.3;
/** Metres per second at the speed of the clip: see `add_monstrous` and tools/blender/motions.py. */
const PACE = { lumber: (1.9 * 30) / 27, walk: 1.65, run: (2.6 * 30) / 18 };
/** A body on the ground sinks away in the end. */
const SINKS_FOR = 1.6;

/** A weapon as others see it: in a hand, or on the ground. The grip is at the origin. */
export function createWeapon(
  assets: GameAssets,
  name: Exclude<Weapon, 'none'>,
  limbOf = 0,
): THREE.Object3D {
  if (name === 'arm' || name === 'leg') return createLimb(assets, name, limbOf);
  const weapon = getPart(assets.village, name).clone();
  weapon.position.set(0, 0, 0);
  weapon.traverse((child) => {
    child.castShadow = child instanceof THREE.Mesh;
  });
  return weapon;
}

const limbs = new WeakMap<GameAssets, Map<string, THREE.Object3D>>();
/** How far a limb is bent, and how thick it is where it came off. */
const LIMBS = {
  arm: { joint: 'fore_R', bend: -0.5, thick: 0.065 },
  leg: { joint: 'shin_R', bend: 0.45, thick: 0.085 },
};

/** What was ripped off a villager, sleeve and all. The grip is just above the bloody end. */
function createLimb(assets: GameAssets, name: 'arm' | 'leg', look: number): THREE.Object3D {
  const known = limbs.get(assets) ?? new Map<string, THREE.Object3D>();
  limbs.set(assets, known);
  const key = `${name} ${look}`;
  let limb = known.get(key);
  if (!limb) {
    const { joint, bend, thick } = LIMBS[name];
    const { model } = createPerson(assets, `villager_${look % LOOKS}`);
    model.part(joint).rotation.x = bend;
    const piece = model.sever(`${name}_R`);
    if (!piece) throw new Error(`Nobody has a ${name}`);
    piece.geometry.userData.shared = true;
    const stump = getPart(assets.gore, 'stump').clone();
    stump.position.set(0, 0, 0);
    stump.scale.setScalar(thick);
    piece.add(stump);
    // It hung down, and now points up.
    piece.rotation.x = Math.PI;
    piece.position.set(0, -0.1, 0);
    limb = new THREE.Group().add(piece);
    known.set(key, limb);
  }
  return limb.clone();
}

/** Shows one monster or villager. */
export class Actor {
  readonly model: AnimatedModel;
  /** How far a clip that `gore` follows has got, from 0 to 1, now and a frame ago. */
  progress = { before: 0, now: 0 };
  /** Burnt black. */
  charred = false;
  readonly #assets: GameAssets;
  readonly #size: number;
  #weaponName: Weapon = 'none';
  #limbOf = 0;
  #weapon: THREE.Object3D | undefined;
  #yaw: number;
  #backwards = false;
  /** Throws a pitchfork, which has left its hand halfway through. */
  #hurls = false;
  #flash = 0;
  /** After it was held by hands, it still is a bit where these were. */
  readonly #late = new THREE.Vector3();
  #sinking = 0;

  constructor(assets: GameAssets, fighter: Fighter, id: number) {
    this.#assets = assets;
    const who: Who =
      fighter.kind === 'monster' ? `monster_${monsterOf(id)}` : `villager_${fighter.look % LOOKS}`;
    const { model, size } = createPerson(assets, who);
    this.model = model;
    this.#size = size;
    this.#yaw = yawOf(fighter);
  }

  /** The burning end of a torch, if it carries one. */
  get flame(): THREE.Vector3 | undefined {
    if (this.#weaponName !== 'torch' || !this.#weapon) return undefined;
    return this.#weapon.localToWorld(new THREE.Vector3(0, 0.82, 0));
  }

  flash(): void {
    this.#flash = FLASH_SECONDS;
  }

  update(fighter: Fighter, delta: number): void {
    const { model } = this;
    const { object } = model;
    this.#late.multiplyScalar(Math.exp(-delta * 9));
    object.position.set(fighter.x, fighter.y, fighter.z).add(this.#late);
    // Whoever is torn apart should be seen by everybody.
    const wanted = fighter.action === 'tear' || fighter.action === 'rip' ? 0 : yawOf(fighter);
    this.#yaw += (wanted - this.#yaw) * (1 - Math.exp(-delta * 18));
    object.rotation.y = this.#yaw;

    this.#turnLegs(fighter, delta);
    this.#animate(fighter);
    model.update(delta);
    this.#hold(fighter);

    this.#flash = Math.max(0, this.#flash - delta);
    if (this.charred) model.tint('#2b211c');
    if (this.#flash > 0 && fighter.action !== 'ko') model.glow('#ff5040', 0.07);
    else if (fighter.burning > 0) model.glow('#ff5a14', 0.1 + 0.06 * Math.random());
    else model.glow('#000000', 0);
  }

  /** Lies across the hands of whoever holds it over their head. */
  lieIn(holder: Actor): void {
    const { object } = this.model;
    holder.model.object.updateWorldMatrix(true, true);
    const palm = (side: 'L' | 'R') =>
      holder.model.part(`hand_${side}`).getWorldPosition(new THREE.Vector3());
    const at = palm('L').add(palm('R')).multiplyScalar(0.5);
    // The clip keeps the hips where they are when somebody stands.
    at.y += 0.24 - this.model.part('hips').position.y;
    this.#late.add(at).sub(object.position);
    object.position.copy(at);
  }

  /**
   * Shares a pitchfork with `second`, who is behind it, back to front: next to each other as long as they stand, and
   * on top once they lie.
   */
  leanOn(second: Actor): void {
    const front = new THREE.Vector3(0, 0, BETWEEN).applyQuaternion(
      this.model.part('spine').getWorldQuaternion(new THREE.Quaternion()),
    );
    this.model.object.position.y += Math.max(0, front.y);
    second.model.object.position.x -= front.x;
    second.model.object.position.z -= front.z;
  }

  /** A pitchfork that went in at the front, and out at the back, and maybe through somebody else as well. */
  impale(fork: THREE.Object3D, quiver: number, throughTwo: boolean): void {
    const chest = this.model.part('spine');
    if (fork.parent !== chest) chest.add(fork);
    const size = chest.getWorldScale(new THREE.Vector3()).x;
    fork.scale.setScalar(1 / size);
    fork.position.set(0.03, 0.2 + 0.1 / size, (throughTwo ? 1 - BETWEEN : 1) / size);
    fork.rotation.set(-Math.PI / 2 - 0.12 + quiver, 0, 0);
  }

  /** What is left disappears below the ground. False once it has. */
  sink(delta: number): boolean {
    const { position } = this.model.object;
    const depth = () => 0.55 * (this.#sinking / SINKS_FOR) ** 2;
    const before = depth();
    this.#sinking += delta;
    // Whoever lay on top of somebody comes down first.
    position.y = position.y > 0 ? Math.max(0, position.y - delta) : position.y + before - depth();
    return this.#sinking < SINKS_FOR;
  }

  /** They go wherever their feet lead, but look at the monster. */
  #turnLegs({ kind, action, vx, vz }: Fighter, delta: number): void {
    const { model } = this;
    let turn = 0;
    this.#backwards = false;
    if (action === 'free' && Math.hypot(vx, vz) > 0.3) {
      const away = Math.atan2(vx, vz) - this.#yaw;
      turn = Math.atan2(Math.sin(away), Math.cos(away));
      this.#backwards = Math.abs(turn) > 1.8 && kind === 'villager';
      if (this.#backwards) turn -= Math.sign(turn) * Math.PI;
    }
    model.twist += (turn - model.twist) * Math.min(1, delta * 12);
  }

  #animate(fighter: Fighter): void {
    const { model, progress } = this;
    const { action, actionTicks } = fighter;
    progress.before = progress.now;
    progress.now = 0;
    if (action === 'held') return model.play('held');
    this.#hurls = action === 'throw' && (this.#hurls || fighter.weapon === 'pitchfork');
    if (action !== 'free') {
      const part = actionTicks / (moveOf(fighter)?.ticks ?? CLIP_TICKS[action] ?? 20);
      progress.now = part;
      if (progress.before > part) progress.before = 0;
      if (action === 'ko') return model.pose('dead', part, 0.08);
      return model.pose(this.#hurls ? 'hurl' : action, action === 'thrown' ? part % 1 : part);
    }
    if (fighter.y > 0) return model.pose('jump', 0.5 - fighter.vy / 20, 0.1);
    const speed = Math.hypot(fighter.vx, fighter.vz) / this.#size;
    if (fighter.kind === 'monster') return this.#lumber(fighter, speed);

    if (fighter.burning > 0) return model.play('panic', 1.3);
    const back = this.#backwards ? -1 : 1;
    const hold = HOLDS[fighter.weapon];
    const gait = speed < 0.3 ? 'fists' : speed < 2 ? 'walk' : 'run';
    const pace = gait === 'fists' ? 1 : (back * speed) / PACE[gait];
    model.play(gait, pace, 0.15, { half: 'lower', inStep: gait !== 'fists' });
    model.play(hold === 'fists' && gait === 'run' ? 'run' : hold, 1, 0.15, { half: 'upper' });
  }

  #lumber({ holding, weapon }: Extract<Fighter, { kind: 'monster' }>, speed: number): void {
    const { model } = this;
    const carrying = holding > 0 ? 'carry_' : '';
    const legs = speed < 0.3 ? 'loom' : 'lumber';
    const pace = legs === 'loom' ? 1 : speed / PACE.lumber;
    model.play(`${carrying}${legs}`, pace, 0.15, { half: 'lower' });
    const arms = weapon === 'none' ? `${carrying}${legs}` : HOLDS[weapon];
    model.play(arms, weapon === 'none' ? pace : 1, 0.15, { half: 'upper' });
  }

  #hold({ weapon: name, limbOf }: Fighter): void {
    if (name === this.#weaponName && limbOf === this.#limbOf) return;
    this.#weapon?.removeFromParent();
    this.#weapon = undefined;
    this.#weaponName = name;
    this.#limbOf = limbOf;
    if (name === 'none') return;
    this.#weapon = createWeapon(this.#assets, name, limbOf);
    // Across the palm: up when the forearm points forward.
    this.#weapon.rotation.set(Math.PI / 2, Math.PI, 0);
    this.#weapon.position.y = -0.075;
    this.model.part('hand_R').add(this.#weapon);
  }
}

/** Sideways, but turned a little towards the camera, so that the face can be seen. */
const yawOf = ({ right }: Fighter) => (right ? 1 : -1) * (Math.PI / 2 - 0.35);
