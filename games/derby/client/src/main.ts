import { makeMatte, Screen, Sounds } from '@peer/engine';
import type { NetClient } from '@peer/net';
import { joinRoom, type Mode, readConditions } from '@peer/rooms';
import { element, enterRoom, loadWithProgress, Overlay } from '@peer/shell';
import { type ChatMessage, derby, type Entity, type Input, type World } from '../../rules/index.ts';
import { Hud } from './hud.ts';
import { readIntent } from './input.ts';
import { manifest } from './manifest.ts';
import { GameView, type SoundName } from './view/game-view.ts';
import { LoadingView } from './view/loading-view.ts';

const HUD_INTERVAL_MS = 100;
/** Set where there is no server of our own, which leaves p2p. */
const peerJsUrl: string | undefined = import.meta.env.VITE_PEERJS_URL;

const params = new URLSearchParams(location.search);
const screen = new Screen(element<HTMLCanvasElement>('#scene'));
const hud = new Hud();
const overlay = new Overlay();
const emptyWorld: World = new Map();
let client: NetClient<Input, Entity, string, ChatMessage> | undefined;

function play(mode: Mode, room: string) {
  overlay.show();
  const session = joinRoom(derby, {
    mode,
    room,
    server: import.meta.env.VITE_SERVER_URL,
    peerjs: peerJsUrl ? { url: peerJsUrl, game: 'last-car-rolling' } : undefined,
    conditions: readConditions(params),
    onStatus: (status) => overlay.setStatus(status, session.describe()),
    onMessage: ({ from, text }) =>
      overlay.addChatLine(from === session.client.playerId ? 'You' : `Player ${from}`, text),
  });
  const joined = session.client;
  client = joined;
  overlay.connectChat(joined);
  setInterval(() => {
    hud.update(joined.view(), joined.playerId);
    overlay.showStats(joined, screen);
  }, HUD_INTERVAL_MS);
  // Drawing stops while the page is hidden, but the car should not drive on.
  document.addEventListener('visibilitychange', () => {
    joined.input = readIntent().input;
  });
}

const assets = await loadWithProgress(screen, manifest, new LoadingView(), 'Warming up…');
for (const model of [assets.car, assets.stadium]) makeMatte(model);
const sounds = new Sounds<SoundName>(assets);
const view = new GameView(assets, sounds, () => {
  const { input, ...camera } = readIntent();
  if (!client) return { world: emptyWorld, playerId: 0, ...camera };
  client.input = input;
  return { world: client.view(), playerId: client.playerId, ...camera };
});
await screen.warmUp(view);
screen.show(view);

enterRoom(play, peerJsUrl ? ['p2p'] : undefined);
