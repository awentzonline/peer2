import {
  type ClientStatus,
  type Handover,
  type HostedGame,
  NetClient,
  type NetworkConditions,
  type Transport,
  withConditions,
} from '@peer/net';
import { joinSignaling } from './introduction.ts';
import { createP2PConnector } from './p2p.ts';
import { introduceOverPeerJs, type PeerJsAddress } from './peerjs.ts';
import { now, startTicker } from './ticker.ts';
import { connectToServer, type RoomAddress } from './websocket.ts';

export type Mode = 'server' | 'p2p';

/**
 * An architecture is only a way to open connections: called for the first one and again for
 * every reconnect. Everything above it is the same.
 */
export interface Connector<Entity> {
  connect(handover: Handover<Entity> | undefined): Promise<Transport>;
  /** What to call an open connection in the HUD. */
  describe(): string;
  close?(): void;
}

export interface JoinOptions<HostMessage> {
  mode: Mode;
  room: string;
  /**
   * WebSocket origin of the server, such as wss://example.com. Default: that of the page.
   * Only a path, such as /derby, is one of several games there.
   */
  server?: string | undefined;
  /** Introduces p2p players over a PeerJS server, such as the public one, instead of `server`. */
  peerjs?: PeerJsAddress | undefined;
  /** Imitates a bad network. */
  conditions?: NetworkConditions | undefined;
  onStatus(status: ClientStatus): void;
  onMessage(message: HostMessage): void;
}

export interface Session<Input, Entity, ClientMessage, HostMessage> {
  client: NetClient<Input, Entity, ClientMessage, HostMessage>;
  /** The kind of connection, for the player to read. */
  describe(): string;
}

/** Joins a room of any game, and keeps the session running until the page closes. */
export function joinRoom<Input, Entity, ClientMessage, HostMessage>(
  hosted: HostedGame<Input, Entity, ClientMessage, HostMessage>,
  options: JoinOptions<HostMessage>,
): Session<Input, Entity, ClientMessage, HostMessage> {
  const { mode, room, peerjs, conditions } = options;
  // A path is one of the games on the server that this page comes from.
  const { server: at = '' } = options;
  const own = location.origin.replace(/^http/, 'ws');
  const server = at === '' || at.startsWith('/') ? own + at : at;
  const address: RoomAddress = { server, room };
  const connector: Connector<Entity> =
    mode === 'p2p'
      ? createP2PConnector(
          hosted,
          peerjs ? introduceOverPeerJs(peerjs, room) : (as, key) => joinSignaling(address, as, key),
        )
      : { connect: () => connectToServer(address), describe: () => 'Connected to server' };

  const connect = async (handover: Handover<Entity> | undefined) => {
    const transport = await connector.connect(handover);
    if (!conditions) return transport;
    return withConditions(transport, conditions, {
      now,
      schedule: setTimeout,
      random: Math.random,
    });
  };
  const client = new NetClient(hosted.game, connect, {
    now,
    random: Math.random,
    onStatus: (status) => {
      if (status.state === 'ended') close();
      options.onStatus(status);
    },
    onMessage: options.onMessage,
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
