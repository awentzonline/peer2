import type { WorldState } from '@peer/shared';
import { watchKeyboard } from './input.ts';
import { joinServer } from './net/client-server.ts';
import { joinP2P } from './net/p2p.ts';
import { createScene } from './scene.ts';

function element<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element: ${selector}`);
  return found;
}

const lobby = element<HTMLFormElement>('#lobby');
const hud = element<HTMLElement>('#hud');
const status = element<HTMLElement>('#status');
const playerList = element<HTMLElement>('#players');
const drawWorld = createScene(element<HTMLCanvasElement>('#scene'));

function drawPlayerList(world: WorldState, ownId: string) {
  playerList.replaceChildren(
    ...Object.entries(world.players).map(([id, player]) => {
      const item = document.createElement('li');
      const name = id === ownId ? 'You' : 'Player';
      item.textContent = `${name}: ${player.x.toFixed(1)}, ${player.z.toFixed(1)}`;
      item.style.color = `hsl(${player.hue} 70% 65%)`;
      return item;
    }),
  );
}

function play(mode: string, room: string) {
  lobby.hidden = true;
  hud.hidden = false;
  status.textContent = 'Connecting…';

  let ownId = '';
  const join = mode === 'p2p' ? joinP2P : joinServer;
  const session = join(room, {
    onStatus: (text) => {
      status.textContent = text;
    },
    onMessage: (message) => {
      if (message.t === 'welcome') {
        ownId = message.playerId;
      } else {
        drawWorld(message.world);
        drawPlayerList(message.world, ownId);
      }
    },
  });
  watchKeyboard(session.sendInput);
}

lobby.addEventListener('submit', (event) => {
  event.preventDefault();
  const mode = (event.submitter as HTMLButtonElement).value;
  const room = String(new FormData(lobby).get('room'));
  history.replaceState(null, '', `?${new URLSearchParams({ mode, room })}`);
  play(mode, room);
});

// A shared link such as ?mode=p2p&room=lobby joins directly.
const params = new URLSearchParams(location.search);
const mode = params.get('mode');
if (mode === 'server' || mode === 'p2p') play(mode, params.get('room') ?? 'lobby');
