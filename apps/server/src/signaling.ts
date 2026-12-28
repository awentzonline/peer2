import { parseSignalClientMessage, type SignalServerMessage } from '@peer/shared';
import type { WebSocket } from 'ws';

const rooms = new Map<string, { hostId: string; peers: Map<string, WebSocket> }>();

const send = (socket: WebSocket, message: SignalServerMessage) =>
  socket.send(JSON.stringify(message));

/**
 * P2P mode: introduces peers to the room's host (the first peer to join) and relays their
 * WebRTC handshake. No game traffic passes through here. A room ends when its host leaves.
 */
export function joinSignaling(roomName: string, id: string, socket: WebSocket): void {
  let room = rooms.get(roomName);
  if (!room) {
    room = { hostId: id, peers: new Map() };
    rooms.set(roomName, room);
  }
  const { hostId, peers } = room;
  peers.set(id, socket);
  send(socket, { t: 'joined', id, hostId });

  socket.on('message', (raw) => {
    const message = parseSignalClientMessage(raw.toString());
    const target = message && peers.get(message.to);
    // Guests may only talk to the host, never to each other.
    if (!target || (id !== hostId && message.to !== hostId)) return;
    send(target, { t: 'signal', from: id, data: message.data });
  });

  socket.on('close', () => {
    peers.delete(id);
    if (id === hostId) {
      rooms.delete(roomName);
      for (const peer of peers.values()) peer.close(1000, 'host left');
    } else {
      const host = peers.get(hostId);
      if (host) send(host, { t: 'peer-left', id });
    }
  });
}
