import {
  CloseCode,
  type IceServer,
  type SignalClientMessage,
  type SignalServerMessage,
} from './signaling.ts';
import { closeError, openSocket, type RoomAddress } from './websocket.ts';

/** Contents of a relayed signal: one of the two is set. */
export interface Signal {
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

/** A joined signaling connection. */
export interface Signaling {
  hosting: boolean;
  /** When taking over: the previous host left on purpose. */
  hostLeft: boolean;
  iceServers: IceServer[];
  send(to: string, signal: Signal): void;
  close(leaving: boolean): void;
  onSignal: ((from: string, signal: Signal) => void) | null;
  onPeerLeft: ((id: string, left: boolean) => void) | null;
  onClose: ((error: Error) => void) | null;
}

/**
 * Joins the signaling of a room; see SignalClientMessage for what `as` and `key` mean. Rejects with
 * GameOverError if the room cannot be joined at all, and as `host` with RoomTakenError.
 * `hostLeft`: the previous host said farewell to this player.
 */
export type Introduce = (
  as: 'any' | 'host' | 'guest',
  key: string,
  hostLeft: boolean,
) => Promise<Signaling>;

/** Unlike `crypto.randomUUID`, this also works on pages without HTTPS. */
export function randomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/** Introduces players over a @peer/server. */
export async function joinSignaling(
  address: RoomAddress,
  as: 'any' | 'host' | 'guest',
  key: string,
): Promise<Signaling> {
  const socket = await openSocket('signal', address);
  const transmit = (message: SignalClientMessage) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };

  return new Promise((resolve, reject) => {
    let signaling: Signaling | undefined;
    socket.onclose = ({ code }) => {
      const error = closeError(code);
      reject(error); // has no effect once resolved
      signaling?.onClose?.(error);
    };
    socket.onmessage = ({ data }) => {
      const message: SignalServerMessage = JSON.parse(data);
      if (message.t === 'joined') {
        signaling = {
          hosting: message.hosting,
          hostLeft: message.hostLeft,
          iceServers: message.iceServers,
          send: (to, data) => transmit({ t: 'signal', to, data }),
          close: (leaving) => socket.close(leaving ? CloseCode.left : CloseCode.reconnecting),
          onSignal: null,
          onPeerLeft: null,
          onClose: null,
        };
        resolve(signaling);
      } else if (message.t === 'signal') {
        signaling?.onSignal?.(message.from, message.data as Signal);
      } else if (message.t === 'probe') {
        transmit({ t: 'alive' });
      } else {
        signaling?.onPeerLeft?.(message.id, message.left);
      }
    };
    transmit({ t: 'join', as, key });
  });
}
