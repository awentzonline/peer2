import type { Cause, Species } from '../../rules/index.ts';

export type Look = 'farmer' | 'mother' | 'smith' | 'widow' | 'elder' | 'girl' | 'boy';

/** The party, by slot. The tint tells people with the same clothes apart. */
export const PARTY: readonly { name: string; look: Look; tint: string }[] = [
  { name: 'Ezra Boone', look: 'farmer', tint: '#ffffff' },
  { name: 'Martha Boone', look: 'mother', tint: '#ffffff' },
  { name: 'Tillie Boone', look: 'girl', tint: '#ffffff' },
  { name: 'Silas Crane', look: 'smith', tint: '#ffffff' },
  { name: 'Old Amos', look: 'elder', tint: '#ffffff' },
  { name: 'Widow Pratt', look: 'widow', tint: '#ffffff' },
  { name: 'Jed Hollis', look: 'farmer', tint: '#d8c0a0' },
  { name: 'Clara Hollis', look: 'mother', tint: '#ffd9b0' },
  { name: 'Tom Hollis', look: 'boy', tint: '#ffffff' },
  { name: 'Gus Lindqvist', look: 'smith', tint: '#c8d8ff' },
  { name: 'Ingrid Lindqvist', look: 'mother', tint: '#d0ffd8' },
  { name: 'Nils Lindqvist', look: 'boy', tint: '#ffd0c0' },
  { name: 'Reverend Pike', look: 'elder', tint: '#b8b8c8' },
  { name: 'Hattie Moss', look: 'widow', tint: '#d0e0ff' },
  { name: 'Caleb Moss', look: 'farmer', tint: '#b8d0b8' },
  { name: 'Ruthie Moss', look: 'girl', tint: '#c0e8ff' },
  { name: 'Patrick Doyle', look: 'smith', tint: '#c8ffc0' },
  { name: 'Nora Doyle', look: 'mother', tint: '#ffc8d8' },
  { name: 'Finn Doyle', look: 'boy', tint: '#c8d0ff' },
  { name: 'Doc Whitlow', look: 'elder', tint: '#ffe0c0' },
  { name: 'Abigail Whitlow', look: 'widow', tint: '#d8ffd0' },
  { name: 'Josiah Reed', look: 'farmer', tint: '#c0c8e8' },
  { name: 'Lucy Reed', look: 'girl', tint: '#ffd0e0' },
  { name: 'Hank Tully', look: 'smith', tint: '#ffe0a0' },
];

export const nameOf = (slot: number): string => PARTY[slot]?.name ?? 'Somebody';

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
