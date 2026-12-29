import { element } from '@peer/shell';
import {
  Draft,
  distance,
  flagToRemove,
  isCamp,
  isNight,
  JOURNEY,
  type Journey,
  jobFor,
  LANDMARKS,
  LENGTH,
  landOf,
  MILES,
  PIONEERS,
  type Pioneer,
  PLAYER,
  type Player,
  RIFLE,
  regionAt,
  TASK_TICKS,
  TICK_RATE,
  turn,
  type World,
  waterDepth,
} from '../../rules/index.ts';
import { ANIMALS, FATES, nameOf } from './names.ts';
import { leadOf, type News, newsBetween } from './news.ts';
import type { Aim } from './view/aim.ts';

const MAX_NEWS = 7;
const BANNER_TICKS = 4 * TICK_RATE;
/** Half of what the compass shows, in radians. */
const VIEW = 1.1;

/** Everything a player has to know about the party, the trail and themselves. */
export class Hud {
  readonly #survivors = element<HTMLElement>('#survivors b');
  readonly #party = element<HTMLElement>('#survivors span');
  readonly #troubles = element<HTMLElement>('#troubles');
  readonly #players = element<HTMLElement>('#players');
  readonly #where = element<HTMLElement>('#where');
  readonly #map = element<HTMLElement>('#map');
  readonly #compass = element<HTMLElement>('#compass');
  readonly #news = element<HTMLElement>('#news');
  readonly #banner = element<HTMLElement>('#banner');
  readonly #crosshair = element<HTMLElement>('#crosshair');
  readonly #prompt = element<HTMLElement>('#prompt');
  readonly #rounds = element<HTMLElement>('#rounds');
  readonly #load = element<HTMLElement>('#load');
  readonly #health = element<HTMLMeterElement>('#health');
  readonly #epilogue = element<HTMLElement>('#epilogue');
  #before: World = new Map();

  /** Returns what has happened, so that it can be heard as well. */
  update(world: World, playerId: number, yaw: number, aim: Aim | undefined): News[] {
    const journey = world.get(JOURNEY);
    if (journey?.kind !== 'journey') return [];
    const news = newsBetween(this.#before, world);
    for (const item of news) this.#tell(item);
    this.#before = world;

    const pioneers = [...world.values()].filter((one) => one.kind === 'pioneer');
    const own = world.get(playerId);
    const player = own?.kind === 'player' ? own : undefined;
    this.#showParty(journey, pioneers, world, playerId);
    this.#showRoute(journey, world);
    this.#showBanner(journey, player, world);
    this.#showEpilogue(journey, pioneers);
    if (!player) return news;
    this.#showCompass(world, journey, player, yaw);
    this.#showOwn(player, aim);
    this.#showPrompt(world, playerId, player, aim?.flagYaw ?? aim?.yaw ?? yaw);
    return news;
  }

  #tell({ text, tone }: News): void {
    const line = document.createElement('li');
    line.textContent = text;
    line.dataset.tone = tone;
    this.#news.prepend(line);
    while (this.#news.childElementCount > MAX_NEWS) this.#news.lastElementChild?.remove();
  }

  #showParty(journey: Journey, pioneers: Pioneer[], world: World, playerId: number): void {
    const living = pioneers.filter(({ action }) => action !== 'dead');
    this.#survivors.textContent = String(living.length);
    this.#party.textContent = `of ${PIONEERS} pioneers`;
    const count = (accept: (one: Pioneer) => boolean, text: string) => {
      const number = living.filter(accept).length;
      return number > 0 ? [`${number} ${text}`] : [];
    };
    this.#troubles.textContent = [
      ...count(({ feral }) => feral, 'desperate'),
      ...count(({ sick }) => sick > 0, 'ill'),
      ...count(({ hunger }) => hunger >= 60, 'hungry'),
      ...count(({ thirst }) => thirst >= 60, 'thirsty'),
    ].join(' · ');
    const store = (id: string, text: string, low: boolean) => {
      const field = element<HTMLElement>(id);
      field.textContent = text;
      field.dataset.low = String(low);
    };
    store('#food', `${journey.food} lb`, journey.food < living.length * 4);
    store('#water', `${journey.water} gal`, journey.water < living.length * 1.5);
    store('#medicine', String(journey.medicine), journey.medicine === 0);

    const rows: HTMLElement[] = [];
    for (const [id, one] of world) {
      if (one.kind !== 'player') continue;
      const row = document.createElement('li');
      // For tests, which cannot see where somebody is.
      Object.assign(row.dataset, { x: one.x.toFixed(1), z: one.z.toFixed(1) });
      const name = document.createElement('span');
      name.textContent = id === playerId ? 'You' : `Player ${id}`;
      const hauled = document.createElement('small');
      hauled.textContent = one.down > 0 ? 'down!' : `${one.hauled} lb`;
      const bar = document.createElement('meter');
      Object.assign(bar, { min: 0, max: PLAYER.health, low: 35, value: one.health });
      bar.setAttribute('aria-label', 'Health');
      row.append(name, hauled, bar);
      rows[id === playerId ? 'unshift' : 'push'](row);
    }
    this.#players.replaceChildren(...rows);
  }

  #showRoute(journey: Journey, world: World): void {
    const lead = leadOf(world);
    const x = Math.max(0, lead?.x ?? 0);
    const miles = Math.max(0, Math.round(((LENGTH - x) / LENGTH) * MILES));
    const time = isNight(journey) ? 'night' : 'day';
    this.#where.textContent = `${regionAt(x).title} · ${time} ${journey.day} · ${miles} miles to go`;
    this.#where.dataset.x = x.toFixed(1);
    const dot = (kind: string, at: number) => {
      const mark = document.createElement('i');
      mark.dataset.kind = kind;
      // West is on the left, as on any map.
      mark.style.left = `${100 - (at / LENGTH) * 100}%`;
      return mark;
    };
    this.#map.replaceChildren(
      ...LANDMARKS.map((landmark) => dot('landmark', landmark.x)),
      ...landOf(journey.seed).rivers.map((river) => dot('river', river.x)),
      dot('wagons', x),
    );
  }

  #showCompass(world: World, journey: Journey, player: Player, yaw: number): void {
    const items: HTMLElement[] = [];
    const add = (kind: string, text: string, bearing: number, always = false) => {
      // Turning right makes the yaw smaller.
      let off = -turn(yaw, bearing) / VIEW;
      if (Math.abs(off) > 1 && !always) return;
      off = Math.max(-0.45, Math.min(0.45, off));
      const item = document.createElement('span');
      item.dataset.kind = kind;
      item.textContent = text;
      item.style.transform = `translateX(calc(-50% + ${off * 210}px))`;
      items.push(item);
    };
    const quarter = Math.PI / 2;
    add('point', 'W', quarter);
    add('point', 'N', 0);
    add('point', 'E', -quarter);
    add('point', 'S', Math.PI);
    const to = (place: { x: number; z: number }) =>
      Math.atan2(place.x - player.x, place.z - player.z);
    const [flag] = journey.flags;
    if (flag) add('flag', '⚑', to(flag));
    const lead = leadOf(world);
    if (lead) {
      const away = distance(player, lead);
      if (away > 12) add('wagons', `Wagons ${Math.round(away)} m`, to(lead), true);
    }
    this.#compass.replaceChildren(...items);
  }

  #showOwn(player: Player, aim: Aim | undefined): void {
    const { ammo, reload, carry, health } = player;
    this.#rounds.textContent =
      reload > 0 ? 'reloading…' : '●'.repeat(ammo) + '○'.repeat(RIFLE.rounds - ammo);
    this.#load.textContent = carry > 0 ? `Carrying ${carry} of ${PLAYER.carry} lb of meat` : '';
    this.#health.value = health;
    const on = aim?.on;
    const kind =
      on?.kind === 'bandit' || (on?.kind === 'pioneer' && on.feral)
        ? 'danger'
        : on?.kind === 'pioneer'
          ? 'friend'
          : on?.kind === 'animal'
            ? ['wolf', 'bear', 'snake'].includes(on.species)
              ? 'danger'
              : 'game'
            : 'nothing';
    Object.assign(this.#crosshair.dataset, { on: kind, aiming: player.aiming });
  }

  #showPrompt(world: World, playerId: number, player: Player, yaw: number): void {
    const draft = new Draft(world, 0);
    const job = player.down > 0 ? undefined : jobFor(draft, playerId, player);
    if (!job) {
      const depth = waterDepth(draft.land, player.x, player.z);
      const note =
        depth === 0
          ? ''
          : depth < 0.8
            ? 'Shallow: the wagons can cross here'
            : 'Too deep for the wagons';
      const { flags } = draft.journey;
      const index = flagToRemove(draft.journey, player, yaw);
      const flag = flags[index];
      // Only when it is clear which one is meant.
      const close = flag && distance(player, flag) < 3;
      const seen = flag && Math.abs(turn(yaw, Math.atan2(flag.x - player.x, flag.z - player.z)));
      if (note || !flag || !(close || (seen ?? 1) < 0.07) || player.down > 0) {
        this.#prompt.textContent = note;
        return;
      }
      const key = document.createElement('kbd');
      key.textContent = 'X';
      this.#prompt.replaceChildren(key, ` Remove flag ${index + 1} of ${flags.length}`);
      return;
    }
    const pioneer = draft.pioneers.get(job.target);
    const name = pioneer ? nameOf(pioneer.slot) : '';
    const animal = draft.animals.get(job.target);
    const crate = draft.crates.get(job.target);
    const text = {
      rescue: `Pull ${name} out`,
      revive: `Help Player ${job.target} up`,
      feed: `Give ${name} some meat`,
      cure: `Give ${name} medicine`,
      butcher: `Butcher the ${animal ? ANIMALS[animal.species] : ''} (${animal?.meat ?? 0} lb)`,
      store: `Put ${player.carry} lb into the wagon`,
      repair: 'Repair the wagon',
      open: `Take the ${crate?.goods ?? 'goods'}`,
      taste: 'Taste the water',
    }[job.task];
    const key = document.createElement('kbd');
    key.textContent = 'E';
    this.#prompt.replaceChildren(key, ` ${text} `);
    if (player.task === 'none' || player.work === 0) return;
    const bar = document.createElement('progress');
    bar.value = player.work / TASK_TICKS[job.task];
    this.#prompt.append(bar);
  }

  #showBanner(journey: Journey, player: Player | undefined, world: World): void {
    const { phase, flags, halted, ticks } = journey;
    const broken = [...world.values()].some((one) => one.kind === 'wagon' && one.broken);
    let text = '';
    if (player && player.down > 0) {
      const left = Math.ceil((PLAYER.downTicks - player.down) / TICK_RATE);
      text = `You are down\nBack at the wagons in ${left}`;
    } else if (phase === 'muster') {
      text = 'Press F to plant a flag\nThe wagons follow your flags';
    } else if (phase === 'travel') {
      if (ticks < BANNER_TICKS) text = 'Westward ho!';
      else if (broken) text = 'A wagon has broken down: repair it';
      else if (flags.length === 0 && halted < 6 * TICK_RATE) {
        text = isCamp(journey) ? 'Making camp' : 'The wagons wait for your next flag';
      }
    }
    if (this.#banner.textContent !== text) this.#banner.textContent = text;
    this.#banner.dataset.phase = phase;
  }

  #showEpilogue({ phase }: Journey, pioneers: Pioneer[]): void {
    const over = phase === 'arrived' || phase === 'lost';
    if (!over || !this.#epilogue.hidden) {
      this.#epilogue.hidden = !over;
      return;
    }
    this.#epilogue.hidden = false;
    const alive = pioneers.filter(({ action }) => action !== 'dead').length;
    const [title, text, list] = this.#epilogue.children;
    if (title) title.textContent = `${alive} of ${pioneers.length} reached Oregon`;
    if (text)
      text.textContent = verdict(
        alive,
        pioneers.some(({ eaten }) => eaten),
      );
    list?.replaceChildren(
      ...pioneers
        .toSorted((a, b) => a.slot - b.slot)
        .map(({ slot, cause, action }) => {
          const line = document.createElement('li');
          line.dataset.alive = String(action !== 'dead');
          line.textContent = `${nameOf(slot)} ${FATES[cause]}`;
          return line;
        }),
    );
  }
}

function verdict(alive: number, eaten: boolean): string {
  const share = alive / PIONEERS;
  const words =
    alive === PIONEERS
      ? 'Not a single grave along the trail. They will name a mountain after you.'
      : share >= 0.75
        ? 'A true trailblazer. The valley is full of people who owe you their lives.'
        : share >= 0.4
          ? 'A hard road, like most. Those who are left plant their first field.'
          : alive > 0
            ? 'Few are left to tell the story, and they would rather not.'
            : 'The trail keeps all of them.';
  return eaten ? `${words} Nobody talks about what was in the stew.` : words;
}
