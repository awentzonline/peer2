import { addLevels, makeMatte, Screen, Sounds } from '@peer/engine';
import type { NetClient } from '@peer/net';
import { joinRoom, type Mode, readConditions } from '@peer/rooms';
import { element, enterRoom, loadWithProgress, Overlay } from '@peer/shell';
import {
  type ChatMessage,
  type Entity,
  type Input,
  monsters,
  type World,
} from '../../rules/index.ts';
import { Hud } from './hud.ts';
import { readInput } from './input.ts';
import { manifest, type SoundName } from './manifest.ts';
import { GameView } from './view/game-view.ts';
import { LoadingView } from './view/loading-view.ts';

export type GameClient = NetClient<Input, Entity, string, ChatMessage>;

const HUD_INTERVAL_MS = 100;
/** Set where there is no server of our own, which leaves p2p. */
const peerJsUrl: string | undefined = import.meta.env.VITE_PEERJS_URL;

const params = new URLSearchParams(location.search);
const screen = new Screen(element<HTMLCanvasElement>('#scene'), 1.5);
const hud = new Hud();
const overlay = new Overlay();
const emptyWorld: World = new Map();
let client: GameClient | undefined;

function play(mode: Mode, room: string) {
  overlay.show();
  const session = joinRoom(monsters, {
    mode,
    room,
    server: import.meta.env.VITE_SERVER_URL,
    peerjs: peerJsUrl ? { url: peerJsUrl, game: 'monsters-vs-mob' } : undefined,
    conditions: readConditions(params),
    onStatus: (status) => overlay.setStatus(status, session.describe()),
    onMessage: ({ from, text }) =>
      overlay.addChatLine(from === session.client.playerId ? 'You' : `Player ${from}`, text),
  });
  const joined = session.client;
  client = joined;
  overlay.connectChat(joined);
  setInterval(() => {
    hud.update(joined);
    overlay.showStats(joined, screen);
  }, HUD_INTERVAL_MS);
  // Drawing stops while the page is hidden, but the monster should not walk on.
  document.addEventListener('visibilitychange', () => {
    joined.input = readInput();
  });
}

const assets = await loadWithProgress(screen, manifest, new LoadingView(), 'Bringing it to life…');
// The models are painted wood, cloth and stone: nothing shiny.
const models = Object.values(assets).filter((loaded) => 'scene' in loaded);
for (const model of models) makeMatte(model);
const sounds = new Sounds<SoundName>(assets);
const view = new GameView(assets, sounds, () => {
  if (!client) return { world: emptyWorld, playerId: 0 };
  client.input = readInput();
  return { world: client.view(), playerId: client.playerId };
});
await screen.warmUp(view);
screen.show(view);
// `&fps=30` in the link of a room, or 60, decides it from the start. `&measure` shows where the time goes.
const fps = Number(params.get('fps'));
if (params.has('measure')) overlay.showMeter(screen.measure());
else if (fps >= 10) screen.frameLimit = fps;
else screen.limitWhenSlow(30);
// The game can start without: everybody is drawn in full until then.
addLevels(models).catch(console.warn);

enterRoom(play, peerJsUrl ? ['p2p'] : undefined);
