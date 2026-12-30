import { createLoopback, type HostedGame, type HostOptions, type Transport } from '@peer/net';
import { type Introduce, randomId, type Signaling } from './introduction.ts';
import type { Connector } from './session.ts';
import { now, startTicker } from './ticker.ts';
import { RtcTransport } from './webrtc.ts';
import { HostLeftError, RoomTakenError } from './websocket.ts';

const CONNECT_TIMEOUT_MS = 10_000;
const SIGNALING_RETRY_MS = 2000;

/**
 * P2P mode, as a star: the first player in a room runs the NetHost in their browser and plays
 * through a loopback; everybody else opens one WebRTC connection to it.
 *
 * When the host goes away, every guest gets here again through its normal reconnect. The
 * signaling makes one of them the new host, which continues from what it last saw.
 */
export function createP2PConnector<I, E, C, H>(
  hosted: HostedGame<I, E, C, H>,
  introduce: Introduce,
): Connector<E> {
  const key = randomId();
  let hosting: Hosting | undefined;
  let current: Signaling | undefined;
  let toHost: RtcTransport | undefined;
  let hostLeft = false;

  return {
    async connect(handover) {
      if (hosting) return hosting.connect();
      current?.close(false);
      const signaling = await introduce(handover ? 'guest' : 'any', key, hostLeft);
      current = signaling;
      if (!signaling.hosting) {
        const transport = await connectToHost(signaling);
        toHost = transport;
        hostLeft = false;
        transport.onFarewell = () => {
          hostLeft = true;
        };
        return transport;
      }
      hosting = startHosting(hosted, introduce, key, signaling, {
        ...(handover && { resume: { handover, hostLeft: signaling.hostLeft } }),
        onReplaced: () => {
          hosting = undefined;
        },
      });
      hostLeft = false;
      return hosting.connect();
    },
    describe: () => (hosting ? 'Hosting (p2p)' : 'Connected to host (p2p)'),
    close() {
      if (hosting) hosting.close();
      else {
        // Not left to the client, whose farewell may be held up by an imitated bad network.
        toHost?.close(true);
        current?.close(true);
      }
    },
  };
}

async function connectToHost(signaling: Signaling): Promise<RtcTransport> {
  const transport = new RtcTransport(signaling.iceServers, (signal) => signaling.send('', signal));
  signaling.onSignal = (_from, signal) => ignoreBadSignals(transport.receiveSignal(signal));
  const failed = new Promise<never>((_resolve, reject) => {
    setTimeout(() => reject(new Error('Timed out')), CONNECT_TIMEOUT_MS);
    signaling.onClose = reject;
  });
  try {
    await Promise.race([transport.offer().then(() => transport.ready), failed]);
  } catch (error) {
    transport.close(false);
    signaling.close(false);
    throw error;
  }
  signaling.onClose = (error) => {
    // Losing the signaling server does not matter now, but the news that the host left does.
    if (!(error instanceof HostLeftError)) return;
    transport.close(false);
    transport.onClose?.(true);
  };
  return transport;
}

interface Hosting {
  connect(): Promise<Transport>;
  close(): void;
}

function startHosting<I, E, C, H>(
  hosted: HostedGame<I, E, C, H>,
  introduce: Introduce,
  key: string,
  first: Signaling,
  { resume, onReplaced }: Pick<HostOptions<C, E>, 'resume'> & { onReplaced(): void },
): Hosting {
  const host = hosted.createHost({
    now,
    createToken: randomId,
    migratable: true,
    ...(resume && { resume }),
  });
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
      if (left) guests.get(id)?.close(false);
      guests.delete(id);
    };
    signaling.onClose = reconnect;
  };

  // New guests need the signaling server, so keep trying for as long as the game runs.
  const reconnect = () => {
    if (closed) return;
    setTimeout(async () => {
      try {
        const next = await introduce('host', key, false);
        if (closed) return next.close(true);
        signaling = next;
        listen();
      } catch (error) {
        // The others went on without this host. Follow them, unless some of them stayed.
        if (error instanceof RoomTakenError && host.connectedCount <= 1) stepDown();
        else reconnect();
      }
    }, SIGNALING_RETRY_MS);
  };
  listen();

  const stop = () => {
    closed = true;
    stopTicker();
    // Not the end of the game: the guests will find themselves a new host.
    host.release();
  };
  const stepDown = () => {
    onReplaced();
    stop(); // disconnects this player too, who then reconnects as a guest
  };

  return {
    async connect(): Promise<Transport> {
      const [own, far] = createLoopback(queueMicrotask);
      host.accept(far, { local: true });
      return own;
    },
    close() {
      for (const guest of guests.values()) guest.close(true);
      stop();
      signaling.close(true);
    },
  };
}

/** A malformed or outdated signal only means that this one connection will not open. */
function ignoreBadSignals(result: Promise<void>): void {
  result.catch((error: unknown) => console.warn('Ignored a signal:', error));
}
