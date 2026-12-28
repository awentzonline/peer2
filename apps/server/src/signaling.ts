import { randomUUID } from 'node:crypto';
import {
  CloseCode,
  isDeliberate,
  parseSignalClientMessage,
  type SignalClientMessage,
  type SignalServerMessage,
} from '@peer/shared';
import type { WebSocket } from 'ws';
import { createIceServers } from './ice.ts';

interface Room {
  hostKey: string;
  /** Null while the host has lost its connection to this server. */
  host: { id: string; socket: WebSocket } | null;
  guests: Map<string, WebSocket>;
  expiry?: NodeJS.Timeout;
}

/** How long a room waits for its host to come back. Games already running are not affected. */
const HOST_GRACE_MS = 15_000;
const JOIN_TIMEOUT_MS = 10_000;

const rooms = new Map<string, Room>();

const send = (socket: WebSocket | undefined, message: SignalServerMessage) =>
  socket?.send(JSON.stringify(message));

/**
 * P2P mode: introduces guests to the room's host (the first to join) and relays their WebRTC
 * handshake. No game traffic passes through here.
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
  const existing = rooms.get(roomName);
  if (as === 'guest' && !existing) {
    socket.close(CloseCode.hostLeft);
    return () => {};
  }
  if (existing && existing.hostKey !== key) {
    if (as === 'host') socket.close(CloseCode.roomTaken);
    else if (!existing.host) socket.close(CloseCode.hostUnavailable);
    else return addGuest(existing, id, socket);
    return () => {};
  }
  const room = existing ?? { hostKey: key, host: null, guests: new Map() };
  rooms.set(roomName, room);
  return setHost(roomName, room, id, socket);
}

function setHost(roomName: string, room: Room, id: string, socket: WebSocket) {
  clearTimeout(room.expiry);
  room.host?.socket.close(CloseCode.reconnecting); // an older connection of the same host
  room.host = { id, socket };
  send(socket, { t: 'joined', id, hosting: true, iceServers: createIceServers(process.env) });

  const end = () => {
    if (rooms.get(roomName) === room) rooms.delete(roomName);
    for (const guest of room.guests.values()) guest.close(CloseCode.hostLeft);
  };
  socket.on('close', (code) => {
    if (room.host?.socket !== socket) return;
    room.host = null;
    if (isDeliberate(code)) end();
    else room.expiry = setTimeout(end, HOST_GRACE_MS).unref();
  });
  return (message: SignalClientMessage) => {
    if (message.t !== 'signal') return;
    send(room.guests.get(message.to), { t: 'signal', from: id, data: message.data });
  };
}

function addGuest(room: Room, id: string, socket: WebSocket) {
  room.guests.set(id, socket);
  send(socket, { t: 'joined', id, hosting: false, iceServers: createIceServers(process.env) });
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
