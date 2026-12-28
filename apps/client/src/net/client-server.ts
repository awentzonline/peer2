import type { ClientMessage } from '@peer/shared';
import { openSocket, type Session, type SessionEvents } from './session.ts';

/** The server simulates; this browser only sends input and draws snapshots. */
export function joinServer(room: string, events: SessionEvents): Session {
  const socket = openSocket('play', room);
  socket.onopen = () => events.onStatus('Connected to server');
  socket.onclose = () => events.onStatus('Disconnected');
  socket.onmessage = ({ data }) => events.onMessage(JSON.parse(data));

  return {
    sendInput(input) {
      if (socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify({ t: 'input', input } satisfies ClientMessage));
    },
  };
}
