import type { ClientStatus, NetworkConditions } from '@peer/net';
import type { ChatMessage } from '@peer/shared';
import { watchKeyboard } from './input.ts';
import { type GameClient, joinRoom, type Mode } from './net/session.ts';
import { startScene } from './scene.ts';

function element<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element: ${selector}`);
  return found;
}

const lobby = element<HTMLFormElement>('#lobby');
const hud = element<HTMLElement>('#hud');
const statusLine = element<HTMLElement>('#status');
const playerList = element<HTMLElement>('#players');
const statsLine = element<HTMLElement>('#stats');
const chatLog = element<HTMLElement>('#chat');
const chatForm = element<HTMLFormElement>('#say');

const HUD_INTERVAL_MS = 100;
const MAX_CHAT_LINES = 6;

const params = new URLSearchParams(location.search);
let client: GameClient | undefined;
startScene(element<HTMLCanvasElement>('#scene'), () => client?.view() ?? new Map());

function play(mode: Mode, room: string) {
  lobby.hidden = true;
  hud.hidden = false;
  statusLine.textContent = 'Connecting…';

  const session = joinRoom(
    mode,
    room,
    {
      onStatus: (status) => {
        statusLine.textContent = describeStatus(status, session.describe());
      },
      onChat: addChatLine,
    },
    readConditions(),
  );
  const joined = session.client;
  client = joined;
  watchKeyboard((input) => {
    joined.input = input;
  });
  chatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const field = element<HTMLInputElement>('#say input');
    if (joined.send(field.value)) field.value = '';
    field.blur(); // back to playing
  });
  setInterval(() => drawHud(joined), HUD_INTERVAL_MS);
}

function describeStatus(status: ClientStatus, connected: string): string {
  if (status.state === 'connected') return connected;
  if (status.state === 'ended') return `Disconnected: ${status.reason}`;
  return status.state === 'reconnecting' ? 'Reconnecting…' : 'Connecting…';
}

function drawHud(client: GameClient) {
  playerList.replaceChildren(
    ...Array.from(client.view(), ([id, player]) => {
      const item = document.createElement('li');
      const name = id === client.playerId ? 'You' : `Player ${id}`;
      item.textContent = `${name}: ${player.x.toFixed(1)}, ${player.z.toFixed(1)}`;
      item.style.color = `hsl(${player.hue} 70% 65%)`;
      return item;
    }),
  );
  const stats = client.stats;
  const lost = stats.snapshotsLost / Math.max(1, stats.snapshotsLost + stats.snapshotsReceived);
  statsLine.textContent = [
    `Round trip ${Math.round(stats.roundTripMs)} ms, ${(lost * 100).toFixed(1)}% lost`,
    `Others ${Math.round(stats.interpolationMs)} ms behind, ${stats.corrections} corrections`,
  ].join('\n');
}

function addChatLine({ from, text }: ChatMessage) {
  const line = document.createElement('li');
  line.textContent = `${from === client?.playerId ? 'You' : `Player ${from}`}: ${text}`;
  chatLog.append(line);
  while (chatLog.childElementCount > MAX_CHAT_LINES) chatLog.firstElementChild?.remove();
}

/** Imitates a bad network on this client, e.g. ?mode=p2p&lag=80&jitter=30&loss=5 (percent). */
function readConditions(): NetworkConditions | undefined {
  if (!['lag', 'jitter', 'loss'].some((name) => params.has(name))) return undefined;
  const read = (name: string) => Math.max(0, Number(params.get(name)) || 0);
  return {
    latencyMs: read('lag'),
    jitterMs: read('jitter'),
    loss: Math.min(0.9, read('loss') / 100),
    duplicates: 0,
  };
}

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
