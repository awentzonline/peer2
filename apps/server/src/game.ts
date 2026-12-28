import { GameHost, TICK_RATE } from '@peer/shared';
import type { WebSocket } from 'ws';

const rooms = new Map<string, { host: GameHost; timer: NodeJS.Timeout }>();

/** Client-server mode: the simulation for each room runs in this process. */
export function joinGame(roomName: string, id: string, socket: WebSocket): void {
  let room = rooms.get(roomName);
  if (!room) {
    const host = new GameHost();
    room = { host, timer: setInterval(() => host.tick(), 1000 / TICK_RATE) };
    rooms.set(roomName, room);
  }
  const { host, timer } = room;

  host.connect(id, (message) => socket.send(JSON.stringify(message)));
  socket.on('message', (raw) => host.receive(id, raw.toString()));
  socket.on('close', () => {
    host.disconnect(id);
    if (host.playerCount > 0) return;
    clearInterval(timer);
    rooms.delete(roomName);
  });
}
