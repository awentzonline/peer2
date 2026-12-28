import type { Mode } from '@peer/rooms';
import { element } from './dom.ts';

/**
 * Lets the player choose a room and an architecture, and puts both into the address, so that it
 * can be shared: a link such as ?mode=p2p&room=lobby joins directly.
 */
export function enterRoom(play: (mode: Mode, room: string) => void): void {
  const lobby = element<HTMLFormElement>('#lobby');
  const params = new URLSearchParams(location.search);
  lobby.addEventListener('submit', (event) => {
    event.preventDefault();
    const mode = (event.submitter as HTMLButtonElement).value as Mode;
    const room = String(new FormData(lobby).get('room'));
    params.set('mode', mode);
    params.set('room', room);
    history.replaceState(null, '', `?${params}`);
    lobby.hidden = true;
    play(mode, room);
  });
  const mode = params.get('mode');
  if (mode === 'server' || mode === 'p2p') play(mode, params.get('room') ?? 'lobby');
  else lobby.hidden = false;
}
