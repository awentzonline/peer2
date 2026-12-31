import { type EntityId, type Game, struct, uint } from '@peer/net';
import { moveAliens } from './aliens.ts';
import { adopt, createCrowd, follow, moveCrowd, muster, truckOf } from './crowd.ts';
import { Draft } from './draft.ts';
import { chatText, type Entity, entity, type Input, input, type Truck } from './entities.ts';
import { runHideouts } from './hideouts.ts';
import { aboard, controlPeople, hurtPerson, leaveWreck, shakeOff } from './people.ts';
import { moveShots, tumble } from './shots.ts';
import { runStage } from './stage.ts';
import { calmDown, depthOf, drive, hurtTruck, isDriving, keepApart, wreck } from './truck.ts';
import { CLIFF, CREW, CROWD, FALL, LEVEL, LIES_FOR, TICK_RATE, TRUCKS } from './tuning.ts';

export type ChatMessage = { from: number; text: string };

const neutralInput: Input = {
  ...{ drive: 0, steer: 0, fire: false, board: false },
  ...{ aimX: 20, aimY: 3, aimZ: 0 },
};

/** Bunches of armed cousins against aliens, on foot and in pickup trucks, for one to four players. */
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
    const crowds = draft.all('crowd').map(([, crowd]) => crowd);
    const taken = new Set(crowds.map(({ slot }) => slot));
    let slot = 0;
    while (taken.has(slot) && slot < TRUCKS - 1) slot++;
    // Latecomers start next to the others.
    const crowd = createCrowd(slot, crowds[0]?.x ?? LEVEL.start);
    draft.entities.set(id, crowd);
    const count = draft.stage.wave === 0 ? CROWD.start : CROWD.later;
    muster(draft, id, crowd, count, Math.random);
    return draft.entities;
  },

  leave: (world, id) => new Map([...world].filter(([other]) => other !== id)),

  isPredicted: (id, entity, playerId) =>
    id === playerId ||
    ((entity.kind === 'person' || entity.kind === 'truck') && entity.owner === playerId),

  step(world, inputs, tick) {
    const draft = new Draft(world, tick);
    adopt(draft);
    runStage(draft);
    const crowds = draft.all('crowd');
    const wishes = new Map(
      crowds.map(([id, { drive, steer, boarding }]) => [
        id,
        inputs.get(id) ?? { ...neutralInput, drive, steer, board: boarding },
      ]),
    );
    for (const [id, crowd] of crowds) moveCrowd(draft, id, crowd, wishes.get(id) ?? neutralInput);
    for (const [id, truck] of draft.all('truck')) moveTruck(draft, id, truck, wishes);
    keepApart(draft.all('truck'));
    for (const [id, crowd] of crowds) {
      const truck = truckOf(draft, id, crowd);
      if (truck) follow(crowd, truck);
      controlPeople(draft, id, crowd, wishes.get(id) ?? neutralInput);
    }
    runHideouts(draft);
    moveAliens(draft);
    moveShots(draft);
    for (const [id, truck] of draft.all('truck')) {
      // Wrecked in this tick, whatever did it.
      if (truck.wrecked !== 1) continue;
      leaveWreck(draft, id);
      truck.owner = 0;
    }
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
    if (from.kind === 'hideout' || to.kind === 'hideout' || nearest.kind === 'hideout')
      return nearest;
    // Somebody has been brought back.
    if (from.kind !== to.kind || Math.hypot(to.x - from.x, to.y - from.y) > 6) return nearest;
    const mix = (a: number, b: number) => a + (b - a) * t;
    const place = { x: mix(from.x, to.x), y: mix(from.y, to.y), z: mix(from.z, to.z) };
    if (from.kind === 'person' && to.kind === 'person' && nearest.kind === 'person') {
      // Over the top is the short way when both change at once.
      const turn = Math.abs(from.turn - to.turn) > 1 ? nearest.turn : mix(from.turn, to.turn);
      return { ...nearest, ...place, aim: mix(from.aim, to.aim), turn };
    }
    if (from.kind !== 'truck' || to.kind !== 'truck' || nearest.kind !== 'truck') {
      return { ...nearest, ...place };
    }
    const yaw = mix(from.yaw, to.yaw);
    return { ...nearest, ...place, yaw, angle: mix(from.angle, to.angle) };
  },
};

function moveTruck(
  draft: Draft,
  id: EntityId,
  truck: Truck,
  wishes: ReadonlyMap<EntityId, Input>,
): void {
  calmDown(truck);
  if (truck.wrecked) truck.wrecked = Math.min(511, truck.wrecked + 1);
  const people = aboard(draft, id);
  const driver = people.some(([, { seat }]) => seat === 0);
  const wish = (driver && wishes.get(truck.owner)) || neutralInput;
  const { vy } = truck;
  const hit = drive(truck, wish, people.length);
  if (hit > 5) hurtTruck(draft, id, 0, (hit - 4) * 1.5);
  if (vy < -4 && truck.vy > vy + 2) shakeOff(draft, id, -vy);
  const depth = depthOf(truck);
  if (depth > FALL.letsGo) {
    for (const [who, person] of people) {
      if (person.seat !== 0) hurtPerson(draft, who, person, CREW.health, 'fall', 'none');
    }
  }
  if (depth < CLIFF.drop - 2.5 || !isDriving(truck)) return;
  for (const [who, person] of aboard(draft, id)) {
    hurtPerson(draft, who, person, CREW.health, 'fall', 'none');
  }
  wreck(draft, id, truck);
}
