import { AnimatedModel, getPart } from '@peer/engine';
import * as THREE from 'three';
import { type Fighter, moveOf, type Weapon } from '../../../rules/index.ts';
import type { GameAssets } from '../manifest.ts';

const LOOKS = ['farmer', 'smith', 'widow'] as const;
/** Skins for the first four players. */
const TINTS = ['#ffffff', '#ffd9a8', '#a8ccff', '#ffb0c8'];
/** Actions without a fixed length in the rules: how long their clips take, in ticks. */
const CLIP_TICKS = { ko: 20, thrown: 22, slam: 8 } as Record<string, number>;
const FLASH_SECONDS = 0.12;

/** A weapon as others see it: in a hand, or on the ground. The grip is at the origin. */
export function createWeapon(assets: GameAssets, name: Exclude<Weapon, 'none'>): THREE.Object3D {
  const weapon = getPart(assets.weapons, name).clone();
  weapon.position.set(0, 0, 0);
  weapon.traverse((child) => {
    child.castShadow = child instanceof THREE.Mesh;
  });
  return weapon;
}

/** Shows one monster or villager. */
export class Actor {
  readonly model: AnimatedModel;
  readonly #assets: GameAssets;
  readonly #hand: THREE.Object3D;
  #weaponName: Weapon = 'none';
  #weapon: THREE.Object3D | undefined;
  #yaw: number;
  #flash = 0;

  constructor(assets: GameAssets, fighter: Fighter, id: number) {
    this.#assets = assets;
    const monster = fighter.kind === 'monster';
    this.model = new AnimatedModel(assets[monster ? 'monster' : (LOOKS[fighter.look] ?? 'farmer')]);
    if (monster) this.model.tint(TINTS[(id - 1) % TINTS.length] ?? '#ffffff');
    this.#hand = this.model.part('hand_R');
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
    const { object } = this.model;
    // The defeated sink into the ground in the end.
    const sunk = fighter.kind === 'villager' && fighter.action === 'ko' ? fighter.actionTicks : 0;
    object.position.set(fighter.x, fighter.y - Math.max(0, sunk - 55) * 0.03, fighter.z);
    this.#yaw += (yawOf(fighter) - this.#yaw) * (1 - Math.exp(-delta * 18));
    object.rotation.y = this.#yaw;

    this.#animate(fighter);
    this.model.update(delta);
    this.#hold(fighter.weapon);

    this.#flash = Math.max(0, this.#flash - delta);
    if (this.#flash > 0) this.model.glow('#ffffff', 0.4);
    else if (fighter.burning > 0) this.model.glow('#ff5a14', 0.1 + 0.06 * Math.random());
    else this.model.glow('#000000', 0);
  }

  #animate(fighter: Fighter): void {
    const { model } = this;
    const { action, actionTicks } = fighter;
    if (action === 'held') return model.play('held');
    if (action !== 'free') {
      return model.pose(action, actionTicks / (moveOf(fighter)?.ticks ?? CLIP_TICKS[action] ?? 20));
    }
    if (fighter.y > 0) return model.pose('jump', 0.5 - fighter.vy / 20, 0.1);
    const speed = Math.hypot(fighter.vx, fighter.vz);
    if (fighter.kind === 'monster') {
      const carrying = fighter.holding > 0 ? 'carry_' : '';
      if (speed < 0.3) return model.play(`${carrying}idle`);
      return model.play(`${carrying}walk`, speed / 2.6);
    }
    if (fighter.burning > 0) return model.play('panic', 1.2);
    if (speed < 0.3) return model.play('idle');
    model.play('walk', speed / 2.4);
  }

  #hold(name: Weapon): void {
    if (name === this.#weaponName) return;
    this.#weapon?.removeFromParent();
    this.#weapon = undefined;
    this.#weaponName = name;
    if (name === 'none') return;
    this.#weapon = createWeapon(this.#assets, name);
    // Across the palm: up when the forearm points forward.
    this.#weapon.rotation.x = Math.PI / 2;
    this.#hand.add(this.#weapon);
  }
}

/** Sideways, but turned a little towards the camera, so that the face can be seen. */
const yawOf = ({ right }: Fighter) => (right ? 1 : -1) * (Math.PI / 2 - 0.35);
