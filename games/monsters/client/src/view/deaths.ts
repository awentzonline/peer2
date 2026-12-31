import { GUTS, HEAD, pick, shotWounds, TRAMPLED, type Wounds } from '@peer/engine';
import type { Cause } from '../../../rules/index.ts';

const TEETH = ['tooth', 'tooth', 'tooth', 'chunk'];
const HEADLESS: Wounds = { off: ['head'], spills: [...TEETH, 'tongue'] };
const BURST: Wounds = { off: [], pops: true, spills: HEAD };
const SQUASHED: Wounds = {
  ...{ off: ['arm_L', 'leg_R'], flat: 0.45, pops: true },
  spills: [...HEAD, 'guts', 'gut_rope', 'ribs', 'chunk', 'chunk'],
};

/** What each way to go leaves of somebody. It follows from the id, so everybody sees the same. */
const ENDS: Record<Cause, readonly Wounds[]> = {
  none: [{ off: [] }],
  punch: [BURST, { off: ['head', 'arm_R'], spills: TEETH }, HEADLESS],
  smash: [TRAMPLED, SQUASHED],
  slam: [SQUASHED, { off: ['leg_L', 'leg_R'], spills: ['bone', 'bone', 'gut_rope', 'chunk'] }],
  club: [HEADLESS, BURST],
  pitchfork: [],
  // All in one piece, or the pitchfork would have nothing to stick in.
  impaled: [
    { off: [], spills: ['liver', 'chunk', 'chunk'] },
    { off: [], spills: ['kidney', 'gut_rope', 'chunk'] },
  ],
  // Well done.
  torch: [{ off: ['fore_L'], spills: ['steak', 'bone'] }],
  burn: [
    { off: ['fore_R'], spills: ['steak', 'steak', 'bone'] },
    { off: [], spills: ['steak'] },
  ],
  thrown: [
    { off: ['arm_L', 'leg_R'], spills: ['bone', 'gut_rope', 'gut_rope', 'liver', 'chunk'] },
    { off: ['leg_L'], pops: true, spills: [...HEAD, 'ribs'] },
  ],
  bowled: [
    { off: ['leg_L'], spills: ['bone', 'chunk', 'kidney'] },
    { off: ['arm_R', 'shin_R'], spills: ['bone', 'bone', 'chunk'] },
  ],
  torn: [{ off: ['spine'], spills: GUTS }],
  // A monster has the rest: see `limbOf` in rules/entities.ts.
  armless: [{ off: ['arm_R'], spills: ['bone', 'chunk', 'chunk'] }],
  legless: [{ off: ['leg_R'], spills: ['bone', 'chunk', 'gut_rope'] }],
};

export const endOf = (cause: Cause, id: number): Wounds =>
  cause === 'pitchfork' ? shotWounds('spine', id) : pick(ENDS[cause], id);

/** Monsters only fall apart a little: somebody sews them together again. */
export const comeApart = (id: number): Wounds => ({
  off: [pick(['arm_L', 'arm_R', 'fore_L'], id)],
  spills: ['bone', 'chunk', 'chunk', 'gut_rope'],
});
