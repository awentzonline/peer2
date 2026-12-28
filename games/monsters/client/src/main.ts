import { AssetError, loadAssets, makeMatte, Screen, Sounds } from '@peer/engine';
import type { NetClient } from '@peer/net';
import { joinRoom, type Mode, readConditions } from '@peer/rooms';
import {
  type ChatMessage,
  type Entity,
  type Input,
  monsters,
  type World,
} from '../../rules/index.ts';
import { element, Hud } from './hud.ts';
import { readInput } from './input.ts';
import { type GameAssets, manifest } from './manifest.ts';
import { GameView, type SoundName } from './view/game-view.ts';
import { LoadingView } from './view/loading-view.ts';

export type GameClient = NetClient<Input, Entity, string, ChatMessage>;

const HUD_INTERVAL_MS = 100;

const lobby = element<HTMLFormElement>('#lobby');
const params = new URLSearchParams(location.search);
const screen = new Screen(element<HTMLCanvasElement>('#scene'));
const hud = new Hud();
const emptyWorld: World = new Map();
let client: GameClient | undefined;

/** Shows the loading scene until everything has arrived. */
async function load(): Promise<GameAssets> {
  const panel = element<HTMLElement>('#loading');
  const bar = element<HTMLProgressElement>('#loading progress');
  const label = element<HTMLElement>('#loading p');
  const retry = element<HTMLButtonElement>('#loading button');
  const view = new LoadingView();
  screen.show(view);

  for (;;) {
    panel.hidden = false;
    retry.hidden = true;
    view.failed = false;
    try {
      const assets = await loadAssets(manifest, {
        onProgress({ fraction, loaded, total }) {
          view.progress = bar.value = fraction;
          label.textContent = `Bringing it to life… ${loaded} of ${total}`;
        },
      });
      panel.hidden = true;
      return assets;
    } catch (error) {
      if (!(error instanceof AssetError)) throw error;
      console.error(error.message, error.failures);
      view.failed = true;
      label.textContent = `${error.message}. Check your connection.`;
      retry.hidden = false;
      await new Promise((resolve) => retry.addEventListener('click', resolve, { once: true }));
    }
  }
}

function play(mode: Mode, room: string) {
  lobby.hidden = true;
  hud.show();
  const session = joinRoom(monsters, {
    mode,
    room,
    server: import.meta.env.VITE_SERVER_URL,
    conditions: readConditions(params),
    onStatus: (status) => hud.setStatus(status, session.describe()),
    onMessage: (message) => hud.addChatLine(message, session.client.playerId),
  });
  const joined = session.client;
  client = joined;
  hud.connect(joined);
  setInterval(() => hud.update(joined, screen), HUD_INTERVAL_MS);
  // Drawing stops while the page is hidden, but the monster should not walk on.
  document.addEventListener('visibilitychange', () => {
    joined.input = readInput();
  });
}

const assets = await load();
// The models are painted wood, cloth and stone: nothing shiny.
const { monster, farmer, smith, widow, weapons, village } = assets;
for (const model of [monster, farmer, smith, widow, weapons, village]) makeMatte(model);
const sounds = new Sounds<SoundName>(assets);
const view = new GameView(assets, sounds, () => {
  if (!client) return { world: emptyWorld, playerId: 0 };
  client.input = readInput();
  return { world: client.view(), playerId: client.playerId };
});
await screen.warmUp(view);
screen.show(view);

lobby.addEventListener('submit', (event) => {
  event.preventDefault();
  const mode = (event.submitter as HTMLButtonElement).value as Mode;
  const room = String(new FormData(lobby).get('room'));
  params.set('mode', mode);
  params.set('room', room);
  history.replaceState(null, '', `?${params}`);
  play(mode, room);
});

// A shared link such as ?mode=p2p&room=lobby joins directly.
const mode = params.get('mode');
if (mode === 'server' || mode === 'p2p') play(mode, params.get('room') ?? 'lobby');
else lobby.hidden = false;
