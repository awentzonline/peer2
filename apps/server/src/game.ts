import { randomUUID } from 'node:crypto';
import type { Transport } from '@peer/net';
import { CloseCode, createGameHost, type GameHost, isDeliberate } from '@peer/shared';
import type { WebSocket } from 'ws';

const rooms = new Map<string, GameHost>();

/** Client-server mode: the simulation for each room runs in this process. */
export function joinGame(roomName: string, socket: WebSocket): void {
  let host = rooms.get(roomName);
  if (!host) {
    host = createGameHost({ now: () => performance.now(), createToken: randomUUID });
    rooms.set(roomName, host);
    startLoop(roomName, host);
  }
  host.accept(new WsTransport(socket));
}

function startLoop(roomName: string, host: GameHost): void {
  // Timers are imprecise; the host decides itself when a tick is due.
  const timer = setInterval(() => {
    host.update();
    if (!host.isEmpty) return;
    clearInterval(timer);
    rooms.delete(roomName);
  }, 5);
}

class WsTransport implements Transport {
  readonly ordered = true;
  onPacket: Transport['onPacket'] = null;
  onClose: Transport['onClose'] = null;
  readonly #socket: WebSocket;

  constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.on('message', (data) => this.onPacket?.(data as Buffer));
    socket.on('close', (code) => this.onClose?.(isDeliberate(code)));
  }

  get bufferedBytes(): number {
    return this.#socket.bufferedAmount;
  }

  send(packet: Uint8Array): void {
    this.#socket.send(packet);
  }

  close(leaving: boolean): void {
    this.#socket.close(leaving ? CloseCode.left : CloseCode.reconnecting);
  }
}
