import { type HostOptions, NetHost } from '@peer/net';
import type { Entity, Input } from './entities.ts';
import { type ChatMessage, game } from './game.ts';

export type GameHost = NetHost<Input, Entity, string, ChatMessage>;

/** One room of the game. Runs in the Node server, or in the hosting player's browser (p2p). */
export function createGameHost(options: Omit<HostOptions<string, Entity>, 'onMessage'>): GameHost {
  const host: GameHost = new NetHost(game, {
    maxPlayers: 4,
    ...options,
    onMessage(from, text) {
      if (text.trim() !== '') host.broadcast({ from, text });
    },
  });
  return host;
}
