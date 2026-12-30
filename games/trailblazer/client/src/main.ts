import { addLevels, makeMatte, Screen, Sounds } from '@peer/engine';
import type { NetClient } from '@peer/net';
import { joinRoom, type Mode, readConditions } from '@peer/rooms';
import { element, enterRoom, loadWithProgress, Overlay } from '@peer/shell';
import {
  type ChatMessage,
  type Entity,
  game,
  type Input,
  trailblazer,
  type World,
} from '../../rules/index.ts';
import { Hud } from './hud.ts';
import { readIntent } from './input.ts';
import { manifest, type SoundName } from './manifest.ts';
import { GameView } from './view/game-view.ts';
import { LoadingView } from './view/loading-view.ts';

const HUD_INTERVAL_MS = 100;
/** Set where there is no server of our own, which leaves p2p. */
const peerJsUrl: string | undefined = import.meta.env.VITE_PEERJS_URL;

const params = new URLSearchParams(location.search);
const screen = new Screen(element<HTMLCanvasElement>('#scene'), 1.5);
const hud = new Hud();
const overlay = new Overlay();
const emptyWorld: World = new Map();
let client: NetClient<Input, Entity, string, ChatMessage> | undefined;
let yaw = 0;

function play(mode: Mode, room: string) {
  overlay.show();
  const session = joinRoom(trailblazer, {
    mode,
    room,
    server: import.meta.env.VITE_SERVER_URL,
    peerjs: peerJsUrl ? { url: peerJsUrl, game: 'trailblazer-oregon' } : undefined,
    conditions: readConditions(params),
    onStatus: (status) => overlay.setStatus(status, session.describe()),
    onMessage: ({ from, text }) =>
      overlay.addChatLine(from === session.client.playerId ? 'You' : `Player ${from}`, text),
  });
  const joined = session.client;
  client = joined;
  overlay.connectChat(joined);
  setInterval(() => {
    const news = hud.update(joined.view(), joined.playerId, yaw, view.aim);
    for (const { sound } of news) if (sound) sounds.play(sound, { volume: 0.45, vary: 0 });
    overlay.showStats(joined, screen);
  }, HUD_INTERVAL_MS);
  // Drawing stops while the page is hidden, but the scout should not walk on.
  document.addEventListener('visibilitychange', () => {
    joined.input = game.neutralInput;
  });
}

const assets = await loadWithProgress(screen, manifest, new LoadingView(), 'Loading the wagons…');
const models = Object.values(assets).filter((loaded) => 'scene' in loaded);
for (const model of models) makeMatte(model);
const sounds = new Sounds<SoundName>(assets);
const view = new GameView(assets, sounds, {
  world: () =>
    client
      ? { world: client.view(), playerId: client.playerId }
      : { world: emptyWorld, playerId: 0 },
  intent() {
    const intent = readIntent();
    yaw = intent.yaw;
    return intent;
  },
  send(input) {
    if (client) client.input = input;
  },
});
await screen.warmUp(view);
screen.show(view);
// `&fps=30` in the link of a room, or 60, decides it from the start. `&measure` shows where the time
// goes, and draws as many as there can be.
const fps = Number(params.get('fps'));
if (params.has('measure')) overlay.showMeter(screen.measure());
else if (fps >= 10) screen.frameLimit = fps;
else screen.limitWhenSlow(30);
// The game can start without: everybody is drawn in full until then.
addLevels(models).catch(console.warn);

enterRoom(play, peerJsUrl ? ['p2p'] : undefined);
