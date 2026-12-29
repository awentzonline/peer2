import type { Cause, Species } from '../../rules/index.ts';

/** The party, by slot. What they look like is in assets/lib/cast.py, in the same order. */
export const PARTY: readonly string[] = [
  'Ezra Boone',
  'Martha Boone',
  'Tillie Boone',
  'Silas Crane',
  'Old Amos',
  'Widow Pratt',
  'Jed Hollis',
  'Clara Hollis',
  'Tom Hollis',
  'Gus Lindqvist',
  'Ingrid Lindqvist',
  'Nils Lindqvist',
  'Reverend Pike',
  'Hattie Moss',
  'Caleb Moss',
  'Ruthie Moss',
  'Patrick Doyle',
  'Nora Doyle',
  'Finn Doyle',
  'Doc Whitlow',
  'Abigail Whitlow',
  'Josiah Reed',
  'Lucy Reed',
  'Hank Tully',
];

export const nameOf = (slot: number): string => PARTY[slot] ?? 'Somebody';

export const FATES: Record<Cause, string> = {
  none: 'reached Oregon',
  wolves: 'was killed by wolves',
  bear: 'was mauled by a bear',
  snakebite: 'has died of a snakebite',
  stampede: 'was trampled in a stampede',
  bandits: 'was shot by bandits',
  bullet: 'was shot by a careless scout',
  dysentery: 'has died of dysentery',
  cholera: 'has died of cholera',
  thirst: 'has died of thirst',
  hunger: 'has starved to death',
  river: 'has drowned',
  cold: 'has frozen to death',
  neighbour: 'was eaten by the others',
};

export const ANIMALS: Record<Species, string> = {
  ...{ rabbit: 'rabbit', deer: 'deer', bison: 'bison', wolf: 'wolf', bear: 'bear' },
  snake: 'rattlesnake',
};
