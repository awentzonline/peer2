import { element } from '@peer/shell';
import { MONSTER, STAGE, type Stage, WAVES } from '../../rules/index.ts';
import type { GameClient } from './main.ts';
import { MONSTERS, monsterOf } from './names.ts';

/** Health bars and announcements. */
export class Hud {
  readonly #players = element<HTMLElement>('#players');
  readonly #banner = element<HTMLElement>('#banner');
  readonly #wave = element<HTMLElement>('#wave');

  update(client: GameClient): void {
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
      details.textContent = `${MONSTERS[monsterOf(id)]} · ${entity.score} KO${weapon}`;
      row.append(name, bar, details);
      if (id === client.playerId) rows.unshift(row);
      else rows.push(row);
    }
    this.#players.replaceChildren(...rows);

    const stage = world.get(STAGE);
    if (stage?.kind === 'stage') this.#showStage(stage);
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
