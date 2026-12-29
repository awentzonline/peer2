import { advance } from '@peer/net';
import { Draft, JOURNEY } from '../rules/draft.ts';
import type { Input, World } from '../rules/entities.ts';
import { game } from '../rules/game.ts';
import { setOut } from '../rules/journey.ts';
import { scout } from '../rules/scout.ts';
import { TICK_RATE } from '../rules/tuning.ts';

/*
 * Plays one journey without a picture and prints how it went, to see what a change of the tuning
 * does. Start a few side by side, each with another run number: `npm run balance -w @game/trailblazer -- [players] [run]`.
 */
const [players = 1, run = 1, minutes = 22] = process.argv.slice(2).map(Number);

let world: World = new Map();
for (let id = 1; id <= players; id++) world = game.join(world, id);
// The same run always leads through the same country.
const start = new Draft(world, run * 1000);
setOut(start, start.random(JOURNEY));
world = start.finish();
const started = performance.now();
const marks: string[] = [];
let draft = new Draft(world, 0);
let ticks = 0;
while (!['arrived', 'lost'].includes(draft.journey.phase) && ticks < minutes * 60 * TICK_RATE) {
  const tick = run * 1000 + ++ticks; // another seed for each run
  const inputs = new Map<number, Input>();
  for (let id = 1; id <= players; id++) inputs.set(id, scout(draft, id));
  world = advance(game, world, inputs, tick);
  draft = new Draft(world, tick);
  if (ticks % (90 * TICK_RATE) !== 0) continue;
  const { food, water, medicine } = draft.journey;
  const x = Math.round(draft.lead?.x ?? 0);
  marks.push(`${x}m ${draft.living().length}p ${food}f ${water}w ${medicine}m`);
}
const causes: Record<string, number> = {};
for (const { cause } of draft.pioneers.values()) causes[cause] = (causes[cause] ?? 0) + 1;
const { none: alive = 0, ...dead } = causes;
const time = (ticks / TICK_RATE / 60).toFixed(1);
const cost = ((performance.now() - started) / ticks).toFixed(2);
console.log(
  `#${run} ${draft.journey.phase} after ${time} min, ${alive} alive ${JSON.stringify(dead)}\n` +
    `   ${marks.join(' | ')}\n   ${cost} ms per tick, ${world.size} entities`,
);
