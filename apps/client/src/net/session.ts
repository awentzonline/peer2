import {
  type ClientStatus,
  type Handover,
  NetClient,
  type NetworkConditions,
  type Transport,
  withConditions,
} from '@peer/net';
import { type ChatMessage, game, type PlayerInput, type PlayerState } from '@peer/shared';
import { createP2PConnector } from './p2p.ts';
import { now, startTicker } from './ticker.ts';
import { connectToServer } from './websocket.ts';

export type Mode = 'server' | 'p2p';
export type GameClient = NetClient<PlayerInput, PlayerState, string, ChatMessage>;

/**
 * An architecture is only a way to open connections: called for the first one and again for
 * every reconnect. Everything above it is the same.
 */
export interface Connector {
  connect(handover: Handover<PlayerState> | undefined): Promise<Transport>;
  /** What to call an open connection in the HUD. */
  describe(): string;
  close?(): void;
}

export interface SessionEvents {
  onStatus(status: ClientStatus): void;
  onChat(message: ChatMessage): void;
}

/** Joins a room and keeps the session running until the page closes. */
export function joinRoom(
  mode: Mode,
  room: string,
  events: SessionEvents,
  conditions?: NetworkConditions,
): { client: GameClient; describe(): string } {
  const connector: Connector =
    mode === 'p2p'
      ? createP2PConnector(room)
      : { connect: () => connectToServer(room), describe: () => 'Connected to server' };

  const connect = async (handover: Handover<PlayerState> | undefined) => {
    const transport = await connector.connect(handover);
    if (!conditions) return transport;
    return withConditions(transport, conditions, {
      now,
      schedule: setTimeout,
      random: Math.random,
    });
  };
  const client: GameClient = new NetClient(game, connect, {
    now,
    random: Math.random,
    onStatus: (status) => {
      if (status.state === 'ended') close();
      events.onStatus(status);
    },
    onMessage: events.onChat,
  });

  const stopTicker = startTicker(() => client.update());
  const close = () => {
    stopTicker();
    connector.close?.();
  };
  // Tell the others at once, instead of leaving them to find out from the silence.
  addEventListener('pagehide', () => client.close());
  return { client, describe: connector.describe };
}
