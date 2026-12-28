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

/** Rejects with GameOverError if the room cannot be joined at all. */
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
