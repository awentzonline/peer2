import { parseClientMessage, type ServerMessage } from './protocol.ts';
import { type PlayerInput, step, type WorldState } from './sim.ts';

type Send = (message: ServerMessage) => void;

/**
 * The authority for one room. It knows nothing about transports, so the same class runs in
 * the Node server (client-server) and in the hosting player's browser (p2p).
 * The owner calls `tick()` at TICK_RATE.
 */
export class GameHost {
  #world: WorldState = { tick: 0, players: {} };
  #joined = 0;
  readonly #inputs = new Map<string, PlayerInput>();
  readonly #connections = new Map<string, Send>();

  get playerCount(): number {
    return this.#connections.size;
  }

  connect(id: string, send: Send): void {
    this.#connections.set(id, send);
    const slot = this.#joined++;
    const player = { x: ((slot % 5) - 2) * 2, z: 0, hue: (slot * 137) % 360 };
    // Snapshots already handed out share this object, so replace it instead of mutating.
    this.#world = { ...this.#world, players: { ...this.#world.players, [id]: player } };
    send({ t: 'welcome', playerId: id });
  }

  receive(id: string, raw: string): void {
    const message = parseClientMessage(raw);
    if (message && this.#connections.has(id)) this.#inputs.set(id, message.input);
  }

  disconnect(id: string): void {
    this.#connections.delete(id);
    this.#inputs.delete(id);
    const { [id]: _removed, ...players } = this.#world.players;
    this.#world = { ...this.#world, players };
  }

  tick(): void {
    this.#world = step(this.#world, this.#inputs);
    for (const send of this.#connections.values()) send({ t: 'snapshot', world: this.#world });
  }
}
