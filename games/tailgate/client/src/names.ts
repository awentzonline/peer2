import type { EntityId } from '@peer/net';

/** Of trucks and of players. */
export const PAINTS = ['#b5342a', '#2f6fb0', '#d9a02a', '#3f8a4a'] as const;
/** By look: who is who in assets/cast.json. */
export const COUSINS = [
  ...['Darlene Pruitt', 'Big Randy', 'Uncle Merle', 'Meemaw'],
  ...['Tiny', 'Cletus', 'Bubba Ray', 'Loretta', 'Earl'],
] as const;

export const paintOf = (slot: number): string => PAINTS[slot] ?? PAINTS[0];
export const cousinOf = (look: number): string => COUSINS[look] ?? 'Cousin';
export const nameOf = (id: EntityId, playerId: number): string =>
  id === playerId ? 'You' : `Player ${id}`;
