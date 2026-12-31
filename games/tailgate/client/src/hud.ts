import { element } from '@peer/shell';
import {
  isOver,
  type Member,
  STAGE,
  type Stage,
  TICK_RATE,
  type Truck,
  type World,
} from '../../rules/index.ts';
import { cousinOf, nameOf, paintOf } from './names.ts';

const ARMS: Record<Member['weapon'], string> = {
  rifle: 'deer rifle',
  shotgun: 'shotgun',
  launcher: 'drain pipe',
  ak: 'AK-47',
  revolver: 'big iron',
};
const DOING: Record<Member['action'], string> = {
  ...{ fine: '', vomit: 'throwing up', cough: 'coughing up a lung' },
  ...{ squat: 'couldn’t hold it', dead: 'dead' },
};

/** Scores, the state of the truck and its crew, and announcements. */
export class Hud {
  readonly #players = element<HTMLElement>('#players');
  readonly #wave = element<HTMLElement>('#wave');
  readonly #banner = element<HTMLElement>('#banner');
  readonly #crew = element<HTMLElement>('#crew');
  readonly #health = element<HTMLMeterElement>('#health');

  update(world: World, playerId: number): void {
    const trucks: [number, Truck][] = [];
    const count = { alien: 0, body: 0 };
    for (const [id, entity] of world) {
      if (entity.kind === 'truck') trucks.push([id, entity]);
      if (entity.kind === 'alien' && entity.action !== 'dead') count.alien++;
      if (entity.kind === 'body') count.body++;
    }
    trucks.sort(([a], [b]) => a - b);
    this.#players.replaceChildren(
      ...trucks.map(([id, truck]) => {
        const row = document.createElement('li');
        Object.assign(row.dataset, {
          ...{ you: id === playerId, wrecked: truck.wrecked > 0 },
          // For tests, which cannot see the trucks.
          ...{
            x: truck.x.toFixed(1),
            z: truck.z.toFixed(1),
            yaw: truck.yaw.toFixed(2),
            health: truck.health,
          },
          aim: truck.crew.map(({ aim }) => aim.toFixed(2)).join(),
        });
        row.style.setProperty('--paint', paintOf(truck.slot));
        const name = document.createElement('span');
        name.textContent = nameOf(id, playerId);
        const score = document.createElement('small');
        score.textContent = String(truck.score);
        row.append(document.createElement('i'), name, score);
        return row;
      }),
    );
    Object.assign(this.#players.dataset, count);

    const own = world.get(playerId);
    if (own?.kind === 'truck') this.#showTruck(own);
    const stage = world.get(STAGE);
    if (stage?.kind === 'stage') this.#showStage(stage, own?.kind === 'truck' ? own : undefined);
  }

  #showTruck({ health, crew }: Truck): void {
    this.#health.value = health;
    this.#crew.replaceChildren(
      ...crew.map(({ look, weapon, action, health: left, venom }) => {
        const row = document.createElement('li');
        Object.assign(row.dataset, { action, venom: venom > 0 });
        const name = document.createElement('span');
        name.textContent = cousinOf(look);
        const meter = document.createElement('meter');
        Object.assign(meter, { max: 60, low: 20, high: 40, optimum: 60, value: left });
        const note = document.createElement('small');
        const swelling = venom > 55 ? 'head about to pop' : venom > 0 ? 'head is swelling' : '';
        note.textContent = DOING[action] || swelling || ARMS[weapon];
        row.append(name, meter, note);
        return row;
      }),
    );
  }

  #showStage({ phase, wave, ticks }: Stage, own: Truck | undefined): void {
    this.#wave.textContent = `Wave ${wave + 1}`;
    let text = '';
    if (phase === 'lost') text = 'THAT’S ALL, FOLKS\nThe county is theirs';
    else if (own && isOver(own)) text = 'WATCH THAT FIRST STEP\nIt’s a doozy';
    else if (phase === 'lull') {
      text = wave === 0 ? 'They’re in the corn' : 'Got ’em! Fresh cousins hop on';
    } else if (ticks < 2 * TICK_RATE) text = wave % 5 === 4 ? 'HERE COMES MAMA' : 'GIT ’EM!';
    else if (own?.wrecked) text = 'Truck’s toast\nThere’s another one behind the barn';
    if (this.#banner.textContent !== text) this.#banner.textContent = text;
  }
}
