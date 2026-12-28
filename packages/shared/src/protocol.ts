import type { PlayerInput, WorldState } from './sim.ts';

/** Game messages: the same over WebSocket (client-server) and WebRTC (p2p). */
export type ClientMessage = { t: 'input'; input: PlayerInput };
export type ServerMessage =
  { t: 'welcome'; playerId: string } | { t: 'snapshot'; world: WorldState };

/** Signaling messages: only used to set up WebRTC connections. */
export type SignalClientMessage = { t: 'signal'; to: string; data: unknown };
export type SignalServerMessage =
  | { t: 'joined'; id: string; hostId: string }
  | { t: 'peer-left'; id: string }
  | { t: 'signal'; from: string; data: unknown };

function parseObject(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isAxis = (value: unknown): value is number =>
  typeof value === 'number' && value >= -1 && value <= 1;

/** Validates untrusted input from a player. Returns null for anything malformed. */
export function parseClientMessage(raw: string): ClientMessage | null {
  const message = parseObject(raw);
  if (message?.t !== 'input') return null;
  const input = message.input as Partial<PlayerInput> | null | undefined;
  if (!isAxis(input?.x) || !isAxis(input.z)) return null;
  return { t: 'input', input: { x: input.x, z: input.z } };
}

/** Validates untrusted signaling traffic. `data` is relayed without being inspected. */
export function parseSignalClientMessage(raw: string): SignalClientMessage | null {
  const message = parseObject(raw);
  if (message?.t !== 'signal' || typeof message.to !== 'string') return null;
  return { t: 'signal', to: message.to, data: message.data };
}
