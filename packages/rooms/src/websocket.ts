import { GameOverError, type Transport } from '@peer/net';
import { CloseCode } from './signaling.ts';

const CONNECT_TIMEOUT_MS = 10_000;

export interface RoomAddress {
  /** WebSocket origin of the server. */
  server: string;
  room: string;
}

/** Opens a socket to a @peer/server. Rejects if that takes too long. */
export function openSocket(
  path: 'play' | 'signal',
  { server, room }: RoomAddress,
): Promise<WebSocket> {
  const socket = new WebSocket(`${server}/ws/${path}?room=${encodeURIComponent(room)}`);
  socket.binaryType = 'arraybuffer';
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.close();
      reject(new Error('Timed out'));
    }, CONNECT_TIMEOUT_MS);
    socket.onopen = () => {
      clearTimeout(timeout);
      resolve(socket);
    };
    socket.onclose = () => {
      clearTimeout(timeout);
      reject(new Error('Could not reach the server'));
    };
  });
}

/** Client-server mode: the server runs the game. */
export async function connectToServer(address: RoomAddress): Promise<Transport> {
  const socket = await openSocket('play', address);
  const transport: Transport = {
    ordered: true,
    get bufferedBytes() {
      return socket.bufferedAmount;
    },
    send(packet) {
      if (socket.readyState === WebSocket.OPEN) socket.send(packet);
    },
    close: (leaving) => socket.close(leaving ? CloseCode.left : CloseCode.reconnecting),
    onPacket: null,
    onClose: null,
  };
  socket.onmessage = ({ data }) => {
    // Everything on this path is binary; text can only come from something else.
    if (data instanceof ArrayBuffer) transport.onPacket?.(new Uint8Array(data));
  };
  socket.onclose = () => transport.onClose?.(false);
  return transport;
}

/** The game can go on with another host. */
export class HostLeftError extends Error {}
/** Another player took over this room. */
export class RoomTakenError extends Error {}

/** What a close code of the server means. After a GameOverError, trying again is pointless. */
export function closeError(code: number): Error {
  if (code === CloseCode.hostLeft) return new HostLeftError('The host left');
  if (code === CloseCode.roomTaken) return new RoomTakenError('Somebody else hosts this room');
  if (code === CloseCode.invalidRequest) return new GameOverError('The server refused this room');
  return new Error(`Connection closed (${code})`);
}
