import { makeMatte, Screen, Sounds } from '@peer/engine';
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
import { manifest } from './manifest.ts';
import { GameView, type SoundName } from './view/game-view.ts';
import { LoadingView } from './view/loading-view.ts';

export type GameClient = NetClient<Input, Entity, string, ChatMessage>;

const HUD_INTERVAL_MS = 100;

const params = new URLSearchParams(location.search);
const screen = new Screen(element<HTMLCanvasElement>('#scene'));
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

enterRoom(play);
