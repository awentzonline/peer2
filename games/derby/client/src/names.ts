import type { EntityId } from '@peer/net';
import { isPlayer } from '../../rules/index.ts';

/** By slot: the paint and number of each car, and who drives it when no player does. */
export const PAINTS = [
  '#d8362a',
  '#2f6fd0',
  '#f0b51f',
  '#3f9a4a',
  '#e8e2d4',
  '#8a45b5',
  '#ef7a1a',
  '#28a7a5',
] as const;
export const NUMBERS = [7, 13, 22, 38, 41, 56, 69, 88] as const;
const DRIVERS = ['Rusty', 'Mabel', 'Diesel', 'Big Al', 'Dot', 'Crusher', 'Lefty', 'Gus'] as const;

export const paintOf = (slot: number): string => PAINTS[slot] ?? PAINTS[0];
export const numberOf = (slot: number): number => NUMBERS[slot] ?? 0;
export const nameOf = (id: EntityId, slot: number, playerId: number): string =>
  id === playerId ? 'You' : isPlayer(id) ? `Player ${id}` : (DRIVERS[slot] ?? 'Nobody');
