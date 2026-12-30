import type { Meter, Screen } from '@peer/engine';
import type { ClientStats, ClientStatus } from '@peer/net';
import { element } from './dom.ts';

const MAX_CHAT_LINES = 5;

/** What the overlay needs from a NetClient. */
interface Connection {
  send(text: string): void;
  readonly stats: ClientStats;
}

/** Connection status, network numbers and chat, on top of any game. */
export class Overlay {
  readonly #root = element<HTMLElement>('#hud');
  readonly #status = element<HTMLElement>('#status');
  readonly #stats = element<HTMLElement>('#stats');
  readonly #chat = element<HTMLElement>('#chat');
  readonly #say = element<HTMLFormElement>('#say');

  show(): void {
    this.#root.hidden = false;
    this.#status.textContent = 'Connecting…';
  }

  /** Lets the player chat. Enter opens and sends; Escape cancels. */
  connectChat(client: Connection): void {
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

  addChatLine(author: string, text: string): void {
    const line = document.createElement('li');
    line.textContent = `${author}: ${text}`;
    this.#chat.append(line);
    while (this.#chat.childElementCount > MAX_CHAT_LINES) this.#chat.firstElementChild?.remove();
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

  /** Shows on top of everything where the time goes, large enough to read out or take a photo of. */
  showMeter(meter: Meter): void {
    const text = document.createElement('pre');
    text.id = 'meter';
    document.body.append(text);
    setInterval(() => {
      text.textContent = meter.report;
    }, 500);
  }

  showStats({ stats }: Connection, screen: Screen): void {
    const lost = stats.snapshotsLost / Math.max(1, stats.snapshotsLost + stats.snapshotsReceived);
    this.#stats.textContent = [
      `${Math.round(screen.framesPerSecond)} fps at ${Math.round(screen.resolution * 100)}%`,
      `${Math.round(stats.roundTripMs)} ms`,
      `${(lost * 100).toFixed(1)}% lost`,
      `${stats.corrections} corrections`,
    ].join(' · ');
  }
}
