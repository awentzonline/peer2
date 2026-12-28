/**
 * A connection that carries packets. Implementations exist for browser WebSockets, Node
 * WebSockets and WebRTC; nothing else in this package knows which one is in use.
 */
export interface Transport {
  /** True if every packet arrives in order (WebSocket), whatever `reliable` says. */
  readonly ordered: boolean;
  /** Bytes accepted by `send` that have not left this machine yet. */
  readonly bufferedBytes: number;
  /** Reliable packets arrive once and in order. Others may be lost, repeated or reordered. */
  send(packet: Uint8Array<ArrayBuffer>, reliable: boolean): void;
  /** `leaving` tells the other side not to wait for a reconnect. */
  close(leaving: boolean): void;
  onPacket: ((packet: Uint8Array) => void) | null;
  /**
   * The connection is gone. `left` means that the other side did it on purpose. May be called
   * again with `left` set, when that only becomes known later.
   */
  onClose: ((left: boolean) => void) | null;
}

/** Runs `task` after `delayMs`. `setTimeout` in production, a virtual clock in tests. */
export type Schedule = (task: () => void, delayMs: number) => void;

/** Two connected transports in one process: for a p2p host's own player, and for tests. */
export function createLoopback(schedule: Schedule, ordered = true): [Transport, Transport] {
  const closed = new Set<Transport>();
  const create = (): Transport => ({
    ordered,
    bufferedBytes: 0,
    onPacket: null,
    onClose: null,
    send: () => {},
    close: () => {},
  });
  const a = create();
  const b = create();
  const connect = (from: Transport, to: Transport) => {
    from.send = (packet) => {
      if (!closed.has(from)) schedule(() => !closed.has(to) && to.onPacket?.(packet), 0);
    };
    // Like a socket, this still delivers what was sent before.
    from.close = (leaving) => {
      if (closed.has(from)) return;
      closed.add(from);
      schedule(() => !closed.has(to) && to.onClose?.(leaving), 0);
    };
  };
  connect(a, b);
  connect(b, a);
  return [a, b];
}

export interface NetworkConditions {
  /** One way, in milliseconds. */
  latencyMs: number;
  /** Extra random delay from 0 to this many milliseconds. */
  jitterMs: number;
  /** Chance from 0 to 1 that a packet is lost. */
  loss: number;
  /** Chance from 0 to 1 that a packet arrives twice. */
  duplicates: number;
}

/**
 * Makes a transport behave like a bad network, in both directions. On reliable packets and
 * ordered transports, a loss becomes what it is in practice: a retransmission that holds up
 * everything behind it.
 */
export function withConditions(
  inner: Transport,
  conditions: NetworkConditions,
  { now, schedule, random }: { now: () => number; schedule: Schedule; random: () => number },
): Transport {
  const createLink = (deliver: (packet: Uint8Array<ArrayBuffer>, reliable: boolean) => void) => {
    let lastArrival = 0;
    /** Runs `task` once everything reliable that was sent before has arrived. */
    const finish = (task: () => void) => {
      lastArrival = Math.max(lastArrival, now() + conditions.latencyMs);
      schedule(task, lastArrival - now());
    };
    const send = (packet: Uint8Array<ArrayBuffer>, reliable: boolean) => {
      const { latencyMs, jitterMs, loss, duplicates } = conditions;
      const lost = random() < loss;
      const delay = () => latencyMs + random() * jitterMs;
      if (reliable || inner.ordered) {
        const arrival = now() + delay() + (lost ? 2 * latencyMs + 50 : 0);
        lastArrival = Math.max(lastArrival, arrival);
        schedule(() => deliver(packet, reliable), lastArrival - now());
        return;
      }
      if (lost) return;
      schedule(() => deliver(packet, reliable), delay());
      if (random() < duplicates) schedule(() => deliver(packet, reliable), delay());
    };
    return { send, finish };
  };

  const outgoing = createLink((packet, reliable) => inner.send(packet, reliable));
  const incoming = createLink((packet) => outer.onPacket?.(packet));
  const outer: Transport = {
    ordered: inner.ordered,
    get bufferedBytes() {
      return inner.bufferedBytes;
    },
    send: outgoing.send,
    close: (leaving) => outgoing.finish(() => inner.close(leaving)),
    onPacket: null,
    onClose: null,
  };
  inner.onPacket = (packet) => incoming.send(new Uint8Array(packet), isReliablePacket(packet));
  inner.onClose = (left) => incoming.finish(() => outer.onClose?.(left));
  return outer;
}

/** Every packet starts with this bit; see protocol.ts. */
export const isReliablePacket = (packet: Uint8Array): boolean => ((packet[0] ?? 0) & 1) === 1;
