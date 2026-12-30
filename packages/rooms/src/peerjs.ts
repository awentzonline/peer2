import { GameOverError } from '@peer/net';
import { type Introduce, randomId, type Signal, type Signaling } from './introduction.ts';
import type { IceServer } from './signaling.ts';
import { now } from './ticker.ts';
import { RoomTakenError } from './websocket.ts';

/** Where a PeerJS server is, and which of its ids are ours. */
export interface PeerJsAddress {
  /** With the path and key, such as wss://0.peerjs.com/peerjs?key=peerjs for the public one. */
  url: string;
  /** Keeps the rooms apart from those of everybody else who uses the same server. */
  game: string;
}

/** Free for everybody, like the PeerJS server. There is no such thing for TURN. */
const ICE_SERVERS: IceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

const ROOM_PATTERN = /^[\w-]{1,64}$/;
const OPEN_TIMEOUT_MS = 10_000;
/** How long a missing host has to come back, unless it said farewell. */
const HOST_GRACE_MS = 4000;
/** The server forgets who is silent for about a minute. */
const HEARTBEAT_MS = 5000;

/**
 * Introduces p2p players without a server of our own, over the protocol of PeerJS. Its server only
 * passes messages between ids, and gives an id to one client at a time. So whoever holds the id of
 * the room is its host.
 *
 * The public server hangs up on whoever sends anything but the offers, answers and candidates of a
 * PeerJS data connection. So it is the offer that shows whether there is a host, and players say
 * farewell over their own connection.
 *
 * The server does not know who was in a room. Unlike with our own, a newcomer who arrives after a
 * host is gone and before a guest has taken over starts a new game in that room.
 */
export function introduceOverPeerJs({ url, game }: PeerJsAddress, room: string): Introduce {
  const hostId = `${game}-${room}`;
  let missingSince: number | undefined;

  return async (as, key, hostLeft) => {
    if (!ROOM_PATTERN.test(room)) throw new GameOverError('Invalid room');
    // To take the id while the host is only connecting again would split the room.
    const abandoned =
      hostLeft || (missingSince !== undefined && now() - missingSince > HOST_GRACE_MS);
    if (as !== 'guest' || abandoned) {
      const line = await openLine(url, hostId, key);
      missingSince = undefined;
      if (line) return createHostSignaling(line, hostLeft);
      if (as === 'host') throw new RoomTakenError('Somebody else hosts this room');
    }
    const line = await openLine(url, randomId(), randomId());
    if (!line) throw new Error('This id is taken');
    return createGuestSignaling(line, hostId, (found) => {
      missingSince = found ? undefined : (missingSince ?? now());
    });
  };
}

function createHostSignaling(line: Line, hostLeft: boolean): Signaling {
  const connections = new Map<string, string>();
  const signaling: Signaling = {
    hosting: true,
    hostLeft,
    iceServers: ICE_SERVERS,
    send: (to, signal) => line.send(to, connections.get(to) ?? '', signal),
    close: () => line.close(),
    onSignal: null,
    onPeerLeft: null,
    onClose: null,
  };
  line.onSignal = (from, connection, signal) => {
    connections.set(from, connection);
    signaling.onSignal?.(from, signal);
  };
  line.onClose = (error) => signaling.onClose?.(error);
  return signaling;
}

function createGuestSignaling(
  line: Line,
  hostId: string,
  onHost: (found: boolean) => void,
): Signaling {
  const connection = `dc_${randomId()}`;
  let found = false;
  const signaling: Signaling = {
    hosting: false,
    hostLeft: false,
    iceServers: ICE_SERVERS,
    send: (_to, signal) => line.send(hostId, connection, signal),
    close: () => line.close(),
    onSignal: null,
    onPeerLeft: null,
    onClose: null,
  };
  line.onSignal = (from, _connection, signal) => {
    if (from !== hostId) return;
    found = true;
    onHost(true);
    signaling.onSignal?.(from, signal);
  };
  line.onMissing = (id) => {
    if (id !== hostId || found) return;
    onHost(false);
    signaling.onClose?.(new Error('The host is missing'));
  };
  line.onClose = (error) => signaling.onClose?.(error);
  return signaling;
}

/** A connection to the PeerJS server that holds an id. */
interface Line {
  send(to: string, connection: string, signal: Signal): void;
  /** Gives the id back. Does not call `onClose`. */
  close(): void;
  onSignal: ((from: string, connection: string, signal: Signal) => void) | null;
  /** Nobody has the id that something was sent to. */
  onMissing: ((id: string) => void) | null;
  onClose: ((error: Error) => void) | null;
}

/** Resolves to null if somebody with another token holds the id. */
function openLine(server: string, id: string, token: string): Promise<Line | null> {
  const url = new URL(server);
  url.searchParams.set('id', id);
  url.searchParams.set('token', token);
  const socket = new WebSocket(url);
  const transmit = (message: object) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };

  return new Promise((resolve, reject) => {
    let open = false;
    const line: Line = {
      send: (dst, connection, signal) => transmit({ dst, ...toMessage(connection, signal) }),
      close() {
        line.onClose = null;
        clearTimeout(timeout);
        clearInterval(heartbeat);
        socket.close();
      },
      onSignal: null,
      onMissing: null,
      onClose: null,
    };
    const fail = (message: string) => {
      const error = new Error(message);
      reject(error); // has no effect once resolved
      line.onClose?.(error);
      line.close();
    };
    const timeout = setTimeout(() => fail('Timed out'), OPEN_TIMEOUT_MS);
    const heartbeat = setInterval(() => transmit({ type: 'HEARTBEAT' }), HEARTBEAT_MS);
    socket.onclose = () => fail('Could not reach the server');
    socket.onmessage = ({ data }) => {
      const { type, src, payload } = asRecord(parseJson(data));
      if (type === 'OPEN') {
        open = true;
        clearTimeout(timeout);
        resolve(line);
      } else if (type === 'ID-TAKEN' && !open) {
        line.close();
        resolve(null);
      } else if (type === 'ERROR') {
        fail('The server refused the connection');
      } else if (type === 'EXPIRE') {
        line.onMissing?.(String(src));
      } else if (type === 'OFFER' || type === 'ANSWER' || type === 'CANDIDATE') {
        const { connectionId, sdp, candidate } = asRecord(payload);
        // Anybody can write to an id. The browser refuses contents that make no sense.
        const signal = type === 'CANDIDATE' ? { candidate } : { description: sdp };
        line.onSignal?.(String(src), String(connectionId), signal as Signal);
      }
    };
  });
}

/** A signal in the words of the PeerJS library. */
function toMessage(connectionId: string, { description, candidate }: Signal): object {
  const connection = { type: 'data', connectionId };
  if (!description) return { type: 'CANDIDATE', payload: { ...connection, candidate } };
  if (description.type === 'answer') {
    return { type: 'ANSWER', payload: { ...connection, sdp: description } };
  }
  const channel = { label: connectionId, reliable: true, serialization: 'raw' };
  return { type: 'OFFER', payload: { ...connection, ...channel, sdp: description } };
}

function parseJson(raw: unknown): unknown {
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
