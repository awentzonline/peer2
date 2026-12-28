import { type HostOptions, NetHost } from '@peer/net';
import { type ChatMessage, game, type PlayerInput, type PlayerState } from './game.ts';

export type GameHost = NetHost<PlayerInput, PlayerState, string, ChatMessage>;

/** One room of the game. Runs in the Node server, or in the hosting player's browser (p2p). */
export function createGameHost(
  options: Omit<HostOptions<string, PlayerState>, 'onMessage'>,
): GameHost {
  const host: GameHost = new NetHost(game, {
    ...options,
    onMessage(from, text) {
      if (text.trim() !== '') host.broadcast({ from, text });
    },
  });
  return host;
}
