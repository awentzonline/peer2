import { advance } from '@peer/net';
import {
  CROWD,
  type Crowd,
  freeTruck,
  game,
  HIDING,
  type Input,
  STAGE,
  type Stage,
  TICK_RATE,
  type World,
} from '../rules/index.ts';

/*
 * Lets a computer play, to see how far one gets: `npm run balance -w @game/tailgate -- <games> <minutes>`.
 * It aims well, but not perfectly, stops for everybody who hides, and takes every truck.
 */

const games = Number(process.argv[2] ?? 8);
const minutes = Number(process.argv[3] ?? 8);

/** What a player would do who reacts after a moment. */
function play(world: World, tick: number, way: { ahead: number }): Input {
  const crowd = world.get(1) as Crowd;
  const all = [...world.entries()];
  const near = <T extends { x: number }>(things: T[]) =>
    things.sort((a, b) => Math.abs(a.x - crowd.x) - Math.abs(b.x - crowd.x))[0];
  const pick = <K extends string>(kind: K) =>
    all.flatMap(([id, one]) => (one.kind === kind ? [{ ...one, id }] : [])) as unknown as (Extract<
      ReturnType<World['get']>,
      { kind: K }
    > & { id: number })[];

  const people = pick('person').filter(({ owner }) => owner === 1).length;
  const enemies = pick('alien').filter(({ action }) => action !== 'dead');
  const enemy = near(enemies);
  const sloppy = 0.9 * Math.sin(tick * 0.13);
  const aim =
    enemy && Math.abs(enemy.x - crowd.x) < 24
      ? { aimX: enemy.x - crowd.x, aimY: enemy.y + 0.8 - crowd.y + sloppy, fire: true }
      : { aimX: 15 * way.ahead, aimY: 1, fire: false };

  if (crowd.x > 860) way.ahead = -1;
  if (crowd.x < 40) way.ahead = 1;
  let drive = way.ahead;
  let board = false;
  const parked = pick('truck').map((truck) => [truck.id, truck] as const);
  const hideout = near(pick('hideout').filter(({ people }) => people > 0));
  const wants = people < CROWD.most && hideout && Math.abs(hideout.x - crowd.x) < 45;
  if (wants) {
    const away = hideout.x - crowd.x;
    const braking = (crowd.vx * Math.abs(crowd.vx)) / 22;
    const goal = away - braking;
    drive = Math.abs(goal) < HIDING.near / 2 ? 0 : Math.sign(goal);
  } else if (crowd.truck === 0) {
    const truck = near(
      parked.map(([, one]) => one).filter(({ owner, wrecked }) => owner === 0 && !wrecked),
    );
    if (freeTruck(parked, crowd) !== 0) board = tick % 10 === 0;
    else if (truck) drive = Math.sign(truck.x - crowd.x);
    // On foot it is better to stand and shoot.
    if (enemy && Math.abs(enemy.x - crowd.x) < 14 && enemies.length > 1) drive = 0;
  }
  // In a truck it aims for whoever is ahead.
  const prey = near(
    enemies.filter(({ species, x }) => species === 'grey' && (x - crowd.x) * drive > 2),
  );
  const aside = prey && crowd.truck !== 0 ? prey.z - crowd.z : 0;
  const steer = Math.abs(aside) > 0.6 ? Math.sign(aside) : 0;
  return { ...game.neutralInput, ...aim, aimZ: 0, drive, steer, board };
}

for (let run = 0; run < games; run++) {
  let world: World = game.join(new Map(), 1);
  const way = { ahead: 1 };
  const count = { joined: 0, most: 0, trucks: 0, riding: 0 };
  const died = new Map<string, number>();
  const when: string[] = [];
  const start = run * 50_000;
  let tick = start;
  let wave = 0;
  const end = start + minutes * 60 * TICK_RATE;
  while (tick < end) {
    const last = world;
    world = advance(game, world, new Map([[1, play(world, ++tick, way)]]), tick);
    let people = 0;
    for (const [id, one] of world) {
      const before = last.get(id);
      if (one.kind === 'person') people++;
      if (one.kind === 'person' && !before) count.joined++;
      if (one.kind === 'body' && !before) died.set(one.cause, (died.get(one.cause) ?? 0) + 1);
      if (one.kind === 'truck' && one.wrecked && before?.kind === 'truck' && !before.wrecked)
        count.trucks++;
    }
    count.most = Math.max(count.most, people);
    if ((world.get(1) as Crowd).truck !== 0) count.riding++;
    const stage = world.get(STAGE) as Stage;
    if (stage.wave > wave) {
      wave = stage.wave;
      when.push(`${Math.round((tick - start) / TICK_RATE)}s:${people}`);
    }
    if (stage.phase === 'lost') break;
  }
  const lasted = Math.round((tick - start) / TICK_RATE);
  const dead = [...died].map(([cause, n]) => `${cause} ${n}`).join(', ');
  console.log(
    `${tick < end ? 'lost' : 'alive'} after ${lasted}s in wave ${wave + 1}, joined ${count.joined}, at most ${count.most}, ` +
      `wrecks ${count.trucks}, riding ${Math.round((100 * count.riding) / (tick - start))}% | died: ${dead} | ` +
      `people after each wave: ${when.join(' ')}`,
  );
}
