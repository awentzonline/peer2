import type { PlayerInput, ServerMessage } from '@peer/shared';

/** What the game sees of the network. Every architecture implements this same interface. */
export interface Session {
  sendInput(input: PlayerInput): void;
}

export interface SessionEvents {
  onMessage(message: ServerMessage): void;
  /** Human-readable connection state, for the HUD. */
  onStatus(status: string): void;
}

export function openSocket(path: 'play' | 'signal', room: string): WebSocket {
  const origin = import.meta.env.VITE_SERVER_URL || location.origin.replace(/^http/, 'ws');
  return new WebSocket(`${origin}/ws/${path}?room=${encodeURIComponent(room)}`);
}
