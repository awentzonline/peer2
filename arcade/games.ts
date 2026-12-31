import { GameRooms } from '@peer/server';
import { derby } from '../games/derby/rules/index.ts';
import { monsters } from '../games/monsters/rules/index.ts';
import { tailgate } from '../games/tailgate/rules/index.ts';
import { trailblazer } from '../games/trailblazer/rules/index.ts';

/** Every game by its path, which is also the name of its folder in /games. */
export const games = {
  '/monsters': new GameRooms(monsters),
  '/derby': new GameRooms(derby),
  '/trailblazer': new GameRooms(trailblazer),
  '/tailgate': new GameRooms(tailgate),
};
