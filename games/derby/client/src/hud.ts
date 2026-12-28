import { element } from '@peer/shell';
import {
  type Car,
  carsOf,
  type Dents,
  isOut,
  READY_TICKS,
  ROUND,
  ROUND_TICKS,
  type Round,
  TICK_RATE,
  type WheelName,
  type World,
  wheelState,
} from '../../rules/index.ts';
import { nameOf, numberOf, paintOf } from './names.ts';

/** Standings, damage and announcements. */
export class Hud {
  readonly #players = element<HTMLElement>('#players');
  readonly #clock = element<HTMLElement>('#clock');
  readonly #banner = element<HTMLElement>('#banner');
  readonly #speed = element<HTMLElement>('#speed');
  readonly #engine = element<HTMLMeterElement>('#engine');
  readonly #zones = document.querySelectorAll<SVGElement>('#damage [data-zone]');
  readonly #wheels = document.querySelectorAll<SVGElement>('#damage [data-wheel]');

  update(world: World, playerId: number): void {
    const cars = carsOf(world).sort(
      ([, a], [, b]) => Number(isOut(a)) - Number(isOut(b)) || b.points - a.points,
    );
    this.#players.replaceChildren(
      ...cars.map(([id, car]) => {
        const row = document.createElement('li');
        const total = Object.values(car.dents).reduce((sum, dent) => sum + dent, 0);
        Object.assign(row.dataset, {
          you: id === playerId,
          out: isOut(car),
          // For tests, which cannot see the cars.
          ...{ slot: car.slot, x: car.x.toFixed(1), z: car.z.toFixed(1), damage: total },
        });
        row.style.setProperty('--paint', paintOf(car.slot));
        const number = document.createElement('b');
        number.textContent = String(numberOf(car.slot));
        const name = document.createElement('span');
        name.textContent = nameOf(id, car.slot, playerId) + '★'.repeat(Math.min(5, car.wins));
        const points = document.createElement('small');
        points.textContent = String(car.points);
        row.append(number, name, points);
        return row;
      }),
    );

    const own = world.get(playerId);
    if (own?.kind === 'car') this.#showCar(own);
    const round = world.get(ROUND);
    if (round?.kind === 'round') {
      this.#showRound(round, cars, playerId, own?.kind === 'car' ? own : undefined);
    }
  }

  #showCar(car: Car): void {
    this.#speed.textContent = String(Math.round(Math.hypot(car.vx, car.vz) * 3.6));
    this.#engine.value = car.engine;
    for (const shape of this.#zones) {
      const zone = shape.dataset.zone as keyof Dents | 'engine';
      const damage = zone === 'engine' ? 100 - car.engine : car.dents[zone];
      shape.style.fill = `hsl(${130 - damage * 1.3} ${40 + damage * 0.5}% ${zone === 'engine' ? 55 : 42}%)`;
    }
    for (const shape of this.#wheels) {
      shape.dataset.state = wheelState(car, shape.dataset.wheel as WheelName);
    }
  }

  #showRound(
    { phase, ticks, number, winner }: Round,
    cars: [number, Car][],
    playerId: number,
    own: Car | undefined,
  ): void {
    const running = cars.filter(([, car]) => !isOut(car)).length;
    const left = Math.max(0, Math.ceil((ROUND_TICKS - ticks) / TICK_RATE));
    const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    this.#clock.textContent =
      phase === 'fight' ? `${time} · ${running} still rolling` : `Round ${number}`;

    let text = '';
    if (phase === 'ready') text = String(Math.max(1, Math.ceil((READY_TICKS - ticks) / TICK_RATE)));
    else if (phase === 'over') {
      const [id, car] = cars.find(([, { slot }]) => slot === winner) ?? [];
      const name = id === undefined || !car ? 'Nobody' : nameOf(id, car.slot, playerId);
      text = id === playerId ? 'YOU WIN!\nLast car rolling' : `${name} takes it`;
    } else if (ticks < 1.2 * TICK_RATE) text = 'WRECK ’EM!';
    else if (own && isOut(own)) text = own.engine === 0 ? 'ENGINE’S DEAD' : 'NO WHEELS LEFT';
    if (this.#banner.textContent !== text) this.#banner.textContent = text;
  }
}
