/**
 * Messages that introduce p2p players to their host, as JSON over a WebSocket. Rare and small,
 * so readable beats compact. Game traffic never passes through here.
 */
export type SignalClientMessage =
  /**
   * First message. `host` reclaims a room after losing the connection to the server; `guest`
   * returns to a room but never becomes its host. The key is a secret that proves who hosts.
   */
  | { t: 'join'; as: 'any' | 'host' | 'guest'; key: string }
  | { t: 'signal'; to: string; data: unknown };

export type SignalServerMessage =
  | { t: 'joined'; id: string; hosting: boolean; iceServers: IceServer[] }
  /** To the host: a guest is gone. `left` means on purpose, so it will not be back. */
  | { t: 'peer-left'; id: string; left: boolean }
  | { t: 'signal'; from: string; data: unknown };

/** Same shape as the browser's RTCIceServer. */
export interface IceServer {
  urls: string;
  username?: string;
  credential?: string;
}

/** WebSocket close codes. Below 4000 they are standard. */
export const CloseCode = {
  /** Leaving for good. */
  left: 1000,
  /** The page was closed. */
  goingAway: 1001,
  invalidRequest: 1008,
  /** This connection is broken, but its owner intends to come back. */
  reconnecting: 4000,
  /** The host is missing at the moment; try again. */
  hostUnavailable: 4001,
  /** The room is over. */
  hostLeft: 4002,
  /** Somebody else hosts this room now. */
  roomTaken: 4003,
} as const;

export const isDeliberate = (code: number): boolean =>
  code === CloseCode.left || code === CloseCode.goingAway;

/** Validates untrusted messages; null if malformed. `data` is relayed without inspection. */
export function parseSignalClientMessage(raw: string): SignalClientMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { t, as, key, to, data } = value as Record<string, unknown>;
  if (t === 'signal' && typeof to === 'string') return { t, to, data };
  if (t !== 'join' || typeof key !== 'string' || key.length < 16 || key.length > 64) return null;
  return as === 'any' || as === 'host' || as === 'guest' ? { t, as, key } : null;
}
