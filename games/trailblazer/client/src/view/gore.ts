import {
  type AnimatedModel,
  Gore as Bodies,
  type Fluid,
  GUTS,
  HEAD,
  type Joint,
  middleOf,
  pick,
  type Spot,
  shotWounds,
  TRAMPLED,
  type Wounds,
} from '@peer/engine';
import * as THREE from 'three';
import {
  type Animal,
  type Bandit,
  type Cause,
  type Part,
  type Pioneer,
  type Place,
  type Species,
  type Wound,
  zoneOf,
} from '../../../rules/index.ts';
import type { GameAssets, SoundName } from '../manifest.ts';

/*
 * Who gets which of the disgusting things in the engine's `Gore`. What comes off whom follows from
 * the entity's id, so all players see the same.
 */

const VOMIT: Record<Pioneer['ailment'] | 'cannibal', Fluid> = {
  dysentery: ['#8f8a22', '#7a6a1c', '#a8a03a'],
  cholera: ['#c9d47a', '#b5c04a', '#dfe3a8'],
  venom: ['#7fc42a', '#9be02f', '#5fa020'],
  /** Somebody was in there. */
  cannibal: ['#b8321c', '#d05a3a', '#8f8a22'],
};
const RUNS: Fluid = ['#5a3a14', '#6e4a1a', '#7d5a20', '#4a2f12'];
const VENOM_SWELLING = 0.9;

interface Beast {
  /** How thick neck and legs are, and how far the neck leans forward. */
  neck: number;
  leg: number;
  lean: number;
  /** How large what is inside is, compared to that of people. */
  size: number;
  /** What comes out with the meat. */
  butchered: readonly string[];
}
export const BEASTS: Record<Species, Beast> = {
  rabbit: {
    ...{ neck: 0.045, leg: 0.025, lean: 0.9, size: 0.3 },
    butchered: ['drumstick', 'drumstick', 'guts', 'gut_rope', 'liver', 'heart', 'kidney', 'chunk'],
  },
  deer: {
    ...{ neck: 0.075, leg: 0.075, lean: 0.5, size: 0.9 },
    butchered: ['steak', 'drumstick', 'guts', 'gut_rope', 'liver', 'stomach', 'chunk', 'chunk'],
  },
  bison: {
    ...{ neck: 0.22, leg: 0.16, lean: 1.4, size: 1.6 },
    butchered: [
      ...['steak', 'steak', 'ribs', 'guts', 'gut_rope', 'gut_rope', 'stomach', 'liver', 'lung'],
      ...['heart', 'chunk', 'chunk'],
    ],
  },
  wolf: {
    ...{ neck: 0.09, leg: 0.06, lean: 1.1, size: 0.7 },
    butchered: ['steak', 'guts', 'gut_rope', 'kidney', 'spine', 'chunk'],
  },
  bear: {
    ...{ neck: 0.2, leg: 0.17, lean: 1.3, size: 1.4 },
    butchered: [
      'steak',
      'steak',
      'ribs',
      'guts',
      'gut_rope',
      'gut_rope',
      'liver',
      'heart',
      'chunk',
    ],
  },
  snake: {
    ...{ neck: 0.03, leg: 0, lean: 0, size: 0.2 },
    butchered: ['steak', 'spine', 'gut_rope', 'chunk'],
  },
};
const LEGS = ['leg_FL', 'leg_FR', 'leg_BL', 'leg_BR'] as const;

/** What is left of somebody who met this end. `part` is where the last bullet went in. */
function woundsOf(cause: Cause, id: number, part: Part): Wounds | undefined {
  switch (cause) {
    case 'bullet':
    case 'bandits':
      if (part !== 'none') return shotWounds(part, id);
      return pick<Wounds>(
        [
          { off: [], pops: true, spills: HEAD },
          { off: ['arm_L', 'fore_R'], spills: ['chunk', 'chunk', 'bone'] },
          { off: ['head'], spills: ['tooth', 'tooth', 'chunk'] },
          { off: ['leg_R', 'arm_R'], spills: ['chunk', 'heart', 'bone'] },
        ],
        id,
      );
    case 'wolves':
      return {
        off: pick(
          [
            ['arm_L', 'leg_R'],
            ['leg_L', 'fore_R'],
            ['arm_R', 'shin_L', 'fore_L'],
          ],
          id,
        ),
        spills: ['gut_rope', 'gut_rope', 'bone', 'rib', 'rib', 'kidney', 'chunk', 'chunk', 'chunk'],
      };
    case 'bear':
      return pick<Wounds>(
        [
          { off: ['spine'], spills: [...GUTS, 'ribs', 'spine'] },
          { off: ['head', 'arm_L', 'arm_R'], spills: GUTS },
        ],
        id,
      );
    case 'stampede':
      return TRAMPLED;
    case 'neighbour':
      return { off: [pick(['fore_L', 'arm_R', 'shin_R'], id)], spills: GUTS };
    case 'snakebite':
      return { off: [], pops: true, spills: [...HEAD, 'eyeball'] };
    default:
      return undefined;
  }
}

export class Gore extends Bodies {
  readonly #play: (sound: SoundName, at: Place, volume: number) => void;

  constructor(
    { gore }: GameAssets,
    heightAt: (x: number, z: number) => number,
    play: (sound: SoundName, at: Place, volume: number) => void,
  ) {
    super({ parts: gore, heightAt, play });
    this.#play = play;
  }

  /** A bullet went in there: see `shoot`. */
  shootAt(model: AnimatedModel, wound: Wound, species?: Species): boolean {
    const spot = spotOf(wound);
    return spot !== undefined && this.shoot(model, spot, species && BEASTS[species].size);
  }

  /** Only the hole, from before we came. */
  scarAt(model: AnimatedModel, wound: Wound, species?: Species): void {
    const spot = spotOf(wound);
    if (spot) this.scar(model, spot, species && BEASTS[species].size);
  }

  /** Somebody has just died. Nothing of this is for those who die of hunger, cold or water. */
  kill(model: AnimatedModel, { cause, ailment, wound }: Pioneer, id: number): void {
    if (cause === 'dysentery' || cause === 'cholera') return this.erupt(model, VOMIT[ailment]);
    const wounds = woundsOf(cause, id, wound.part);
    if (wounds) this.maim(model, wounds);
  }

  /** The same for somebody who was dead before we came: without the show. */
  settlePioneer(model: AnimatedModel, { cause, wound }: Pioneer, id: number): void {
    const wounds = woundsOf(cause, id, wound.part);
    if (wounds) this.settle(model, wounds);
  }

  killBandit(model: AnimatedModel, { wound }: Bandit, id: number): void {
    const wounds = woundsOf('bandits', id, wound.part);
    if (wounds) this.maim(model, wounds);
  }

  killAnimal(model: AnimatedModel, { species, wound: { part } }: Animal): void {
    const at = middleOf(model);
    const { size } = BEASTS[species];
    if (species === 'rabbit') {
      // A rifle is a bit much for a rabbit.
      this.bleed(at, 2, undefined, size);
      const bits = ['chunk', 'chunk', 'chunk', 'guts', 'gut_rope', 'eyeball', 'eyeball', 'bone'];
      this.throwBits([...bits, 'heart', 'ribs'], at, 5, size);
      this.takeOff(model, 'head', 5, jointOf('rabbit', 'head'));
      return;
    }
    this.bleed(at, species === 'snake' ? 0.6 : 2.2, undefined, size);
    if (species === 'snake') return;
    const belly = model.object.getObjectByName('body');
    this.throwBits(['chunk', 'chunk', 'gut_rope', 'tooth', 'rib'], at, 4, size, belly);
    // The whole leg, wherever it was hit.
    const leg = LEGS.find((name) => part.endsWith(name.slice(3)));
    if (zoneOf(part) === 'head') this.takeOff(model, 'head', 5, jointOf(species, 'head'));
    else if (leg) this.takeOff(model, leg, 5, jointOf(species, 'leg'));
  }

  butcher(at: THREE.Vector3, species: Species): void {
    const { size, butchered } = BEASTS[species];
    this.bleed(at, 1.5, undefined, size);
    this.throwBits(butchered, at, 3.5, size);
    this.#play('squelch', at, 1);
  }

  /** There is always carrot in it, unless somebody was. */
  throwUp(model: AnimatedModel, pioneer: Pioneer, before: number, now: number, delta: number) {
    const lumps = pioneer.tasted ? ['eyeball', 'tooth', 'chunk'] : ['carrot', 'carrot'];
    const colors = VOMIT[pioneer.tasted ? 'cannibal' : pioneer.ailment];
    this.vomit(model, colors, lumps, before, now, delta);
  }

  /** Cholera is known for being mostly water. */
  squat(model: AnimatedModel, { ailment }: Pioneer, before: number, now: number, delta: number) {
    this.relieve(model, ailment === 'cholera' ? VOMIT.cholera : RUNS, before, now, delta);
  }
}

const jointOf = (species: Species, part: 'head' | 'leg'): Joint => {
  const { neck, leg, lean } = BEASTS[species];
  return part === 'head' ? { thick: neck, lean } : { thick: leg, lean };
};

/** Where a wound is, for a model; `undefined` for none. */
const spotOf = ({ part, x, y, z }: Wound): Spot | undefined =>
  part === 'none' ? undefined : { part, at: new THREE.Vector3(x, y, z) };

/** Snakebites make heads grow. */
export const swellingOf = ({ ailment, sick, cause }: Pioneer): number =>
  ailment === 'venom' && (cause === 'none' || cause === 'snakebite')
    ? 1 + (sick / 100) * VENOM_SWELLING
    : 1;
