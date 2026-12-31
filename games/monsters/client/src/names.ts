/** Who is who in assets/cast.json: the monsters by player, and the villagers by look. */
export const MONSTERS = ['Boris', 'Elsa', 'Lon', 'Vincent'] as const;
export const VILLAGERS = [
  ...['Farmer Klaus', 'Smith Otto', 'Widow Greta', 'Mayor Pumpf', 'Liesl'],
  ...['Miller Franz', 'Frau Bruck', 'Young Hansel', 'Gravedigger Ulf', 'Hunter Sepp'],
] as const;

/** Players are numbered from 1. */
export const monsterOf = (id: number): number => (id - 1) % MONSTERS.length;
