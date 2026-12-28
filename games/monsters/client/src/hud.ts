import type { Screen } from '@peer/engine';
import type { ClientStatus } from '@peer/net';
import { type ChatMessage, MONSTER, STAGE, type Stage, WAVES } from '../../rules/index.ts';
import type { GameClient } from './main.ts';

export function element<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element: ${selector}`);
  return found;
}

const MAX_CHAT_LINES = 5;

/** The text and bars on top of the picture. */
export class Hud {
  readonly #root = element<HTMLElement>('#hud');
  readonly #status = element<HTMLElement>('#status');
  readonly #players = element<HTMLElement>('#players');
  readonly #stats = element<HTMLElement>('#stats');
  readonly #banner = element<HTMLElement>('#banner');
  readonly #wave = element<HTMLElement>('#wave');
  readonly #chat = element<HTMLElement>('#chat');
  readonly #say = element<HTMLFormElement>('#say');

  show(): void {
    this.#root.hidden = false;
    this.#status.textContent = 'Connecting…';
  }

  /** Lets the player chat. Enter opens and sends; Escape cancels. */
  connect(client: GameClient): void {
    const field = element<HTMLInputElement>('#say input');
    this.#say.addEventListener('submit', (event) => {
      event.preventDefault();
      if (field.value.trim() !== '') client.send(field.value);
      field.value = '';
      field.blur();
    });
    addEventListener('keydown', (event) => {
      if (event.target === field) {
        if (event.key === 'Escape') field.blur();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        field.focus();
      }
    });
  }

  setStatus(status: ClientStatus, connected: string): void {
    this.#status.textContent =
      status.state === 'connected'
        ? connected
        : status.state === 'ended'
          ? `Disconnected: ${status.reason}`
          : status.state === 'reconnecting'
            ? 'Reconnecting…'
            : 'Connecting…';
  }

  update(client: GameClient, screen: Screen): void {
    const world = client.view();
    const rows: HTMLElement[] = [];
    for (const [id, entity] of world) {
      if (entity.kind !== 'monster') continue;
      const row = document.createElement('li');
      // For tests, which cannot see where a monster is.
      row.dataset.x = entity.x.toFixed(1);
      row.dataset.z = entity.z.toFixed(1);
      const name = document.createElement('span');
      name.textContent = id === client.playerId ? 'You' : `Player ${id}`;
      const bar = document.createElement('meter');
      Object.assign(bar, { min: 0, max: MONSTER.health, low: 30, value: entity.health });
      bar.setAttribute('aria-label', 'Health');
      const details = document.createElement('small');
      const weapon = entity.weapon === 'none' ? '' : ` · ${entity.weapon} (${entity.weaponUses})`;
      details.textContent = `${entity.score} KO${weapon}`;
      row.append(name, bar, details);
      if (id === client.playerId) rows.unshift(row);
      else rows.push(row);
    }
    this.#players.replaceChildren(...rows);

    const stage = world.get(STAGE);
    if (stage?.kind === 'stage') this.#showStage(stage);

    const stats = client.stats;
    const lost = stats.snapshotsLost / Math.max(1, stats.snapshotsLost + stats.snapshotsReceived);
    this.#stats.textContent = [
      `${Math.round(screen.framesPerSecond)} fps at ${Math.round(screen.resolution * 100)}%`,
      `${Math.round(stats.roundTripMs)} ms`,
      `${(lost * 100).toFixed(1)}% lost`,
      `${stats.corrections} corrections`,
    ].join(' · ');
  }

  addChatLine({ from, text }: ChatMessage, playerId: number): void {
    const line = document.createElement('li');
    line.textContent = `${from === playerId ? 'You' : `Player ${from}`}: ${text}`;
    this.#chat.append(line);
    while (this.#chat.childElementCount > MAX_CHAT_LINES) this.#chat.firstElementChild?.remove();
  }

  #showStage({ phase, wave, ticks }: Stage): void {
    const recent = ticks < 70;
    const last = wave === WAVES.length - 1;
    const text = {
      go: wave === 0 ? 'The village is awake…' : 'GO →',
      fight: recent ? (last ? 'The last stand!' : `Mob ${wave + 1}`) : '',
      lost: 'The mob wins… for now',
      won: 'The village is yours!',
    }[phase];
    if (this.#banner.textContent !== text) this.#banner.textContent = text;
    this.#banner.dataset.phase = phase;
    this.#wave.textContent = `Mob ${Math.min(wave + 1, WAVES.length)} of ${WAVES.length}`;
  }
}
