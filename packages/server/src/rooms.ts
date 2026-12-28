import { randomUUID } from 'node:crypto';
import type { HostedGame, NetHost, Transport } from '@peer/net';
import { CloseCode, isDeliberate } from '@peer/rooms/signaling';
import type { WebSocket } from 'ws';

/** Client-server mode: the simulation for each room runs in this process. */
export class GameRooms<I, E, C, H> {
  readonly #hosted: HostedGame<I, E, C, H>;
  readonly #rooms = new Map<string, NetHost<I, E, C, H>>();

  constructor(hosted: HostedGame<I, E, C, H>) {
    this.#hosted = hosted;
  }

  join(name: string, socket: WebSocket): void {
    this.#open(name).accept(new WsTransport(socket));
  }

  #open(name: string): NetHost<I, E, C, H> {
    const existing = this.#rooms.get(name);
    if (existing) return existing;
    const host = this.#hosted.createHost({ now: () => performance.now(), createToken: randomUUID });
    this.#rooms.set(name, host);
    // Timers are imprecise; the host decides itself when a tick is due.
    const timer = setInterval(() => {
      host.update();
      if (!host.isEmpty) return;
      clearInterval(timer);
      this.#rooms.delete(name);
    }, 5);
    return host;
  }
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
