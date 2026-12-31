import { element } from '@peer/shell';
import {
  CROWD,
  type Crowd,
  freeTruck,
  HIDING,
  isDriving,
  type Person,
  STAGE,
  type Stage,
  TICK_RATE,
  type Truck,
  type World,
} from '../../rules/index.ts';
import { cousinOf, nameOf, paintOf } from './names.ts';

const ARMS: Record<Person['weapon'], string> = {
  rifle: 'deer rifle',
  shotgun: 'shotgun',
  launcher: 'drain pipe',
  ak: 'AK-47',
  revolver: 'big iron',
};
const DOING: Record<Person['action'], string> = {
  ...{ fine: '', vomit: 'throwing up', cough: 'coughing up a lung' },
  ...{ squat: 'couldn’t hold it' },
};

/** Scores, the state of the people and their truck, and announcements. */
export class Hud {
  readonly #players = element<HTMLElement>('#players');
  readonly #wave = element<HTMLElement>('#wave');
  readonly #banner = element<HTMLElement>('#banner');
  readonly #crew = element<HTMLElement>('#crew');
  readonly #truck = element<HTMLElement>('#truck label');
  readonly #hint = element<HTMLElement>('#hint');
  readonly #health = element<HTMLMeterElement>('#health');

  update(world: World, playerId: number): void {
    const crowds: [number, Crowd][] = [];
    const people = new Map<number, Person[]>();
    const count = { alien: 0, body: 0 };
    for (const [id, entity] of world) {
      if (entity.kind === 'crowd') crowds.push([id, entity]);
      if (entity.kind === 'person') {
        people.set(entity.owner, [...(people.get(entity.owner) ?? []), entity]);
      }
      if (entity.kind === 'alien' && entity.action !== 'dead') count.alien++;
      if (entity.kind === 'body') count.body++;
    }
    crowds.sort(([a], [b]) => a - b);
    this.#players.replaceChildren(
      ...crowds.map(([id, crowd]) => {
        const row = document.createElement('li');
        const all = people.get(id) ?? [];
        Object.assign(row.dataset, {
          ...{ you: id === playerId, gone: all.length === 0 },
          // For tests, which cannot see anybody.
          ...{ x: crowd.x.toFixed(1), z: crowd.z.toFixed(1), people: all.length },
          riding: all.filter(({ truck }) => truck !== 0).length,
          aim: all.map(({ aim }) => aim.toFixed(2)).join(),
        });
        row.style.setProperty('--paint', paintOf(crowd.slot));
        const name = document.createElement('span');
        name.textContent = nameOf(id, playerId);
        const score = document.createElement('small');
        score.textContent = String(crowd.score);
        row.append(document.createElement('i'), name, score);
        return row;
      }),
    );
    Object.assign(this.#players.dataset, count);

    const own = world.get(playerId);
    const crowd = own?.kind === 'crowd' ? own : undefined;
    const mine = people.get(playerId) ?? [];
    const found = crowd && world.get(crowd.truck);
    const truck = found?.kind === 'truck' ? found : undefined;
    this.#truck.hidden = !truck;
    this.#health.value = truck?.health ?? 0;
    this.#showCrew(mine);
    const hint = crowd ? hintFor(world, crowd, truck, mine.length) : '';
    if (this.#hint.textContent !== hint) this.#hint.textContent = hint;
    const stage = world.get(STAGE);
    if (stage?.kind === 'stage') this.#showStage(stage, world, crowd, mine.length);
  }

  #showCrew(people: readonly Person[]): void {
    this.#crew.replaceChildren(
      ...people.map(({ look, weapon, action, health: left, venom }) => {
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

  #showStage(
    { phase, wave, ticks }: Stage,
    world: World,
    own: Crowd | undefined,
    left: number,
  ): void {
    this.#wave.textContent = `Wave ${wave + 1}`;
    const wrecked = [...world.values()].some(
      (one) =>
        one.kind === 'truck' &&
        one.wrecked > 0 &&
        one.wrecked < 3 * TICK_RATE &&
        own !== undefined &&
        Math.abs(one.x - own.x) < 12,
    );
    let text = '';
    if (phase === 'lost') text = 'THAT’S ALL, FOLKS\nThe county is theirs';
    else if (own && left === 0) text = 'ALL GONE\nSomebody will come over to you';
    else if (wrecked) text = 'Truck’s toast\nLeg it!';
    else if (phase === 'lull') {
      if (ticks > 4 * TICK_RATE) text = '';
      else text = wave === 0 ? 'They’re in the corn' : 'Got ’em!\nCatch your breath';
    } else if (ticks < 2 * TICK_RATE) text = wave % 5 === 4 ? 'HERE COMES MAMA' : 'GIT ’EM!';
    if (this.#banner.textContent !== text) this.#banner.textContent = text;
  }
}

/** What there is to do nearby, or where to go for it. */
function hintFor(world: World, crowd: Crowd, truck: Truck | undefined, count: number): string {
  if (count === 0) return '';
  const nearest = <T extends { x: number }>(all: T[]): T | undefined =>
    all.sort((a, b) => Math.abs(a.x - crowd.x) - Math.abs(b.x - crowd.x))[0];
  const entities = [...world.values()];
  const hideout = nearest(
    entities.filter((one) => one.kind === 'hideout').filter(({ people }) => people > 0),
  );
  const room = count < CROWD.most;
  if (hideout && room && Math.abs(hideout.x - crowd.x) < HIDING.near) {
    return Math.abs(crowd.vx) < HIDING.slow
      ? 'Somebody’s coming out. Wait for ’em!'
      : 'Somebody’s in there. Stop!';
  }
  const trucks = [...world].flatMap(([id, one]) =>
    one.kind === 'truck' ? [[id, one] as const] : [],
  );
  if (!truck && freeTruck(trucks, crowd) !== 0) return 'E  Everybody in!';
  const way = (to: { x: number } | undefined, what: string) => {
    if (!to) return [];
    const away = Math.round(Math.abs(to.x - crowd.x));
    return [to.x > crowd.x ? `${what} ${away} m →` : `← ${what} ${away} m`];
  };
  const parked = trucks.map(([, one]) => one).filter((one) => one.owner === 0 && isDriving(one));
  return [
    ...(truck ? [] : way(nearest(parked), 'Truck')),
    ...(room ? way(hideout, 'Somebody hiding') : []),
  ].join('     ');
}
