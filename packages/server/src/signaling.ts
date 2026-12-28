import { randomUUID } from 'node:crypto';
import {
  CloseCode,
  isDeliberate,
  parseSignalClientMessage,
  type SignalClientMessage,
  type SignalServerMessage,
} from '@peer/rooms/signaling';
import type { WebSocket } from 'ws';
import { createIceServers } from './ice.ts';

interface Room {
  /** Null after the host left on purpose. */
  hostKey: string | null;
  /** Null while the host is not connected to this server. */
  host: { id: string; socket: WebSocket; probe?: NodeJS.Timeout | undefined } | null;
  hostLostAt: number;
  guests: Map<string, WebSocket>;
  /** Everybody who was a guest: they have a copy of the game and may take over. */
  members: Set<string>;
  expiry?: NodeJS.Timeout;
}

/** How long a room without anybody connected here waits for its players to come back. */
const EMPTY_ROOM_MS = 15_000;
/** How long a missing host has to come back before a guest may take over. */
const HOST_GRACE_MS = 4000;
/** How long a host has to prove that its connection still works. */
const PROBE_MS = 3000;
const JOIN_TIMEOUT_MS = 10_000;

const rooms = new Map<string, Room>();

const send = (socket: WebSocket | undefined, message: SignalServerMessage) =>
  socket?.send(JSON.stringify(message));

/**
 * P2P mode: introduces guests to the room's host (the first to join) and relays their WebRTC
 * handshake. No game traffic passes through here.
 *
 * When the host is gone, all guests lose their connection to it and come back here; the first
 * one to arrive becomes the new host. A room where nobody lost the host is left alone, even if
 * the host is not connected here: its game is still running.
 */
export function joinSignaling(roomName: string, socket: WebSocket): void {
  const id = randomUUID();
  let receive: ((message: SignalClientMessage) => void) | undefined;
  const timeout = setTimeout(
    () => socket.close(CloseCode.invalidRequest, 'no join message'),
    JOIN_TIMEOUT_MS,
  );
  socket.on('close', () => clearTimeout(timeout));
  socket.on('message', (raw) => {
    const message = parseSignalClientMessage(raw.toString());
    if (!message) return socket.close(CloseCode.invalidRequest, 'malformed message');
    if (receive) return receive(message);
    if (message.t !== 'join') return;
    clearTimeout(timeout);
    receive = join(roomName, id, socket, message);
  });
}

type Join = Extract<SignalClientMessage, { t: 'join' }>;

function join(roomName: string, id: string, socket: WebSocket, { as, key }: Join) {
  const room: Room = rooms.get(roomName) ?? {
    hostKey: key,
    host: null,
    hostLostAt: 0,
    guests: new Map(),
    members: new Set(),
  };
  rooms.set(roomName, room);
  if (room.hostKey === key) return setHost(roomName, room, id, socket);
  if (as === 'host') {
    socket.close(CloseCode.roomTaken);
    return ignore;
  }
  if (room.host) {
    // Coming back while there is a host suggests that the host has a problem.
    if (as === 'guest') probeHost(room, socket);
    room.members.add(key);
    return addGuest(room, id, socket);
  }
  const abandoned = room.hostKey === null || Date.now() - room.hostLostAt > HOST_GRACE_MS;
  if (as === 'guest' && room.members.has(key) && abandoned) {
    const hostLeft = room.hostKey === null;
    room.hostKey = key;
    return setHost(roomName, room, id, socket, hostLeft);
  }
  socket.close(CloseCode.hostUnavailable);
  return ignore;
}

const ignore = () => {};

/**
 * A connection can be dead without anybody noticing, for example after a cable was pulled. The
 * page has to answer itself: browsers answer WebSocket pings even for a page that hangs.
 */
function probeHost(room: Room, guest: WebSocket): void {
  const { host } = room;
  if (!host || host.probe) return;
  send(host.socket, { t: 'probe' });
  host.probe = setTimeout(() => {
    host.socket.terminate();
    guest.close(CloseCode.hostUnavailable);
  }, PROBE_MS);
}

function setHost(roomName: string, room: Room, id: string, socket: WebSocket, hostLeft = false) {
  clearTimeout(room.expiry);
  const previous = room.host?.socket; // an older connection of the same host
  const host: NonNullable<Room['host']> = { id, socket };
  room.host = host;
  previous?.close(CloseCode.reconnecting);
  const iceServers = createIceServers(process.env);
  send(socket, { t: 'joined', id, hosting: true, hostLeft, iceServers });

  socket.on('close', (code) => {
    clearTimeout(host.probe);
    if (room.host !== host) return;
    room.host = null;
    room.hostLostAt = Date.now();
    if (isDeliberate(code)) {
      room.hostKey = null;
      // Those who are connected here come back at once, and the first one takes over.
      for (const guest of room.guests.values()) guest.close(CloseCode.hostLeft);
      if (room.members.size === 0) {
        rooms.delete(roomName);
        return;
      }
    }
    expireWhenEmpty(roomName, room);
  });
  return (message: SignalClientMessage) => {
    // Anything it says proves that it is alive.
    clearTimeout(host.probe);
    host.probe = undefined;
    if (message.t !== 'signal') return;
    send(room.guests.get(message.to), { t: 'signal', from: id, data: message.data });
  };
}

function expireWhenEmpty(roomName: string, room: Room): void {
  room.expiry = setTimeout(() => {
    if (room.guests.size === 0) rooms.delete(roomName);
    else expireWhenEmpty(roomName, room);
  }, EMPTY_ROOM_MS).unref();
}

function addGuest(room: Room, id: string, socket: WebSocket) {
  room.guests.set(id, socket);
  const iceServers = createIceServers(process.env);
  send(socket, { t: 'joined', id, hosting: false, hostLeft: false, iceServers });
  socket.on('close', (code) => {
    room.guests.delete(id);
    send(room.host?.socket, { t: 'peer-left', id, left: isDeliberate(code) });
  });
  // Guests only ever talk to the host, so `to` does not matter.
  return (message: SignalClientMessage) => {
    if (message.t !== 'signal') return;
    send(room.host?.socket, { t: 'signal', from: id, data: message.data });
  };
}
