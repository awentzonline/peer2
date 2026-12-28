import { createLoopback, GameOverError, type Transport } from '@peer/net';
import { createGameHost } from '@peer/shared';
import type { Connector } from './session.ts';
import { joinSignaling, type Signaling } from './signaling.ts';
import { now, startTicker } from './ticker.ts';
import { RtcTransport } from './webrtc.ts';

const CONNECT_TIMEOUT_MS = 10_000;
const SIGNALING_RETRY_MS = 2000;

/**
 * P2P mode, as a star: the first player in a room runs the GameHost in their browser and plays
 * through a loopback; everybody else opens one WebRTC connection to it.
 */
export function createP2PConnector(room: string): Connector {
  const key = randomToken();
  let hosting: ReturnType<typeof startHosting> | undefined;
  let current: Signaling | undefined;
  let as: 'any' | 'guest' = 'any';

  return {
    async connect() {
      if (hosting) return hosting.connect();
      current?.close(false);
      const signaling = await joinSignaling(room, as, key);
      if (signaling.hosting) {
        hosting = startHosting(room, key, signaling);
        return hosting.connect();
      }
      as = 'guest'; // never take over the room when coming back
      current = signaling;
      return connectToHost(signaling);
    },
    describe: () => (hosting ? 'Hosting (p2p)' : 'Connected to host (p2p)'),
    close() {
      hosting?.close();
      current?.close(true);
    },
  };
}

async function connectToHost(signaling: Signaling): Promise<Transport> {
  const transport = new RtcTransport(signaling.iceServers, (signal) => signaling.send('', signal));
  signaling.onSignal = (_from, signal) => ignoreBadSignals(transport.receiveSignal(signal));
  const failed = new Promise<never>((_resolve, reject) => {
    setTimeout(() => reject(new Error('Timed out')), CONNECT_TIMEOUT_MS);
    signaling.onClose = reject;
  });
  try {
    await Promise.race([transport.offer().then(() => transport.ready), failed]);
  } catch (error) {
    transport.close();
    signaling.close(false);
    throw error;
  }
  signaling.onClose = (error) => {
    // Losing the signaling server does not matter now, but the news that the host left does.
    if (!(error instanceof GameOverError)) return;
    transport.close();
    transport.onClose?.(true);
  };
  return transport;
}

function startHosting(room: string, key: string, first: Signaling) {
  const host = createGameHost({ now, createToken: randomToken });
  const guests = new Map<string, RtcTransport>();
  const stopTicker = startTicker(() => host.update());
  let signaling = first;
  let closed = false;

  const listen = () => {
    signaling.onSignal = (from, signal) => {
      let guest = guests.get(from);
      if (!guest) {
        if (!signal.description) return; // left over from a connection that is gone
        guest = new RtcTransport(signaling.iceServers, (answer) => signaling.send(from, answer));
        guests.set(from, guest);
        host.accept(guest);
      }
      ignoreBadSignals(guest.receiveSignal(signal));
    };
    signaling.onPeerLeft = (id, left) => {
      // Without `left`, only the signaling connection broke; the game goes on.
      if (left) guests.get(id)?.onClose?.(true);
      if (left) guests.get(id)?.close();
      guests.delete(id);
    };
    signaling.onClose = reconnect;
  };

  // New guests need the signaling server, so keep trying for as long as the game runs.
  const reconnect = () => {
    if (closed) return;
    setTimeout(async () => {
      try {
        const next = await joinSignaling(room, 'host', key);
        if (closed) return next.close(true);
        signaling = next;
        listen();
      } catch (error) {
        if (error instanceof GameOverError) console.warn('New players cannot join:', error.message);
        else reconnect();
      }
    }, SIGNALING_RETRY_MS);
  };
  listen();

  return {
    async connect(): Promise<Transport> {
      const [own, far] = createLoopback(queueMicrotask);
      host.accept(far);
      return own;
    },
    close() {
      closed = true;
      host.close();
      stopTicker();
      signaling.close(true);
    },
  };
}

/** A malformed or outdated signal only means that this one connection will not open. */
function ignoreBadSignals(result: Promise<void>): void {
  result.catch((error: unknown) => console.warn('Ignored a signal:', error));
}

/** Unlike `crypto.randomUUID`, this also works on pages without HTTPS. */
function randomToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
