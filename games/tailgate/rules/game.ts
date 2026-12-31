import { type Game, struct, uint } from '@peer/net';
import { moveAliens } from './aliens.ts';
import { controlCrew } from './crew.ts';
import { Draft } from './draft.ts';
import { chatText, type Entity, entity, type Input, input } from './entities.ts';
import { moveShots, tumble } from './shots.ts';
import { createTruck, runStage } from './stage.ts';
import { calmDown, drive, hurtTruck, keepApart, plunge } from './truck.ts';
import { LEVEL, LIES_FOR, TICK_RATE, TRUCKS } from './tuning.ts';

export type ChatMessage = { from: number; text: string };

const neutralInput: Input = {
  ...{ drive: 0, steer: 0, fire: false },
  ...{ aimX: 20, aimY: 3, aimZ: 0 },
};

/** Pickup trucks full of armed cousins against aliens, for one to four players. */
export const game: Game<Input, Entity, string, ChatMessage> = {
  tickRate: TICK_RATE,
  snapshotInterval: 1,
  input,
  neutralInput,
  entity,
  clientMessage: chatText,
  hostMessage: struct({ from: uint(16), text: chatText }),

  join(world, id) {
    const draft = new Draft(world, 0);
    const trucks = draft.all('truck').map(([, truck]) => truck);
    const taken = new Set(trucks.map(({ slot }) => slot));
    let slot = 0;
    while (taken.has(slot) && slot < TRUCKS - 1) slot++;
    // Latecomers start next to the others.
    const x = trucks[0]?.x ?? LEVEL.start;
    draft.entities.set(id, createTruck(slot, x, Math.random));
    return draft.entities;
  },

  leave: (world, id) => new Map([...world].filter(([other]) => other !== id)),

  step(world, inputs, tick) {
    const draft = new Draft(world, tick);
    runStage(draft);
    for (const [id, truck] of draft.all('truck')) {
      const wish = inputs.get(id) ?? { ...neutralInput, drive: truck.drive, steer: truck.steer };
      calmDown(truck);
      if (truck.wrecked) truck.wrecked = Math.min(511, truck.wrecked + 1);
      const hit = drive(truck, wish);
      if (hit > 5) hurtTruck(draft, id, 0, (hit - 4) * 1.5);
      plunge(draft, id, truck);
      controlCrew(draft, id, truck, wish);
    }
    keepApart(draft.all('truck'));
    moveAliens(draft);
    moveShots(draft);
    for (const [id, body] of draft.all('body')) {
      tumble(body);
      body.ticks++;
      if (body.ticks >= LIES_FOR.body) draft.entities.delete(id);
    }
    return draft.entities;
  },

  interpolate(from, to, t) {
    const nearest = t < 0.5 ? from : to;
    if (from.kind === 'stage' || to.kind === 'stage' || nearest.kind === 'stage') return nearest;
    // Somebody got a new truck.
    if (from.kind !== to.kind || Math.hypot(to.x - from.x, to.y - from.y) > 6) return nearest;
    const mix = (a: number, b: number) => a + (b - a) * t;
    const place = { x: mix(from.x, to.x), y: mix(from.y, to.y), z: mix(from.z, to.z) };
    if (from.kind !== 'truck' || to.kind !== 'truck' || nearest.kind !== 'truck') {
      return { ...nearest, ...place };
    }
    const crew = nearest.crew.map((member, i) => {
      const [a, b] = [from.crew[i], to.crew[i]];
      if (!a || !b) return member;
      // Over the top is the short way when both change at once.
      const turn = Math.abs(a.turn - b.turn) > 1 ? member.turn : mix(a.turn, b.turn);
      return { ...member, aim: mix(a.aim, b.aim), turn };
    });
    const yaw = mix(from.yaw, to.yaw);
    return { ...nearest, ...place, yaw, angle: mix(from.angle, to.angle), crew };
  },
};
