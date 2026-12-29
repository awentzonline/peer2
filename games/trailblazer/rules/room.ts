import { type HostedGame, NetHost } from '@peer/net';
import type { Entity, Input } from './entities.ts';
import { type ChatMessage, game } from './game.ts';
import { MAX_PLAYERS } from './tuning.ts';

/** What the server and the client need to know to run this game. */
export const trailblazer: HostedGame<Input, Entity, string, ChatMessage> = {
  game,
  createHost(options) {
    const host: NetHost<Input, Entity, string, ChatMessage> = new NetHost(game, {
      maxPlayers: MAX_PLAYERS,
      ...options,
      onMessage(from, text) {
        if (text.trim() !== '') host.broadcast({ from, text });
      },
    });
    return host;
  },
};
