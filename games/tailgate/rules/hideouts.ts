import type { EntityId } from '@peer/net';
import type { Draft } from './draft.ts';
import type { Crowd, Hideout } from './entities.ts';
import { atOffset, chaseAt, heightBeside, offsetOf } from './land.ts';
import { createPerson, peopleOf, recruit } from './people.ts';
import { CROWD, HIDEOUTS, HIDING, SPECIES } from './tuning.ts';

/** At the beginning about half of them have somebody in them, and the first one always. */
export function openHideouts(draft: Draft): void {
  HIDEOUTS.forEach((x, i) => {
    // Nobody stops in the middle of a chase.
    if (chaseAt(x) > 0) return;
    const people = i === 0 ? 1 : draft.random(i, 300) < HIDING.some ? 1 : 0;
    const y = heightBeside(x, HIDING.door);
    draft.add({ kind: 'hideout', x, y, people, called: 0, found: false });
  });
}

/** After a wave, others have found a place to hide, where nobody is right now. */
export function refill(draft: Draft): void {
  const crowds = draft.all('crowd');
  const empty = draft
    .all('hideout')
    .filter(([, { people, x }]) => people === 0 && crowds.every(([, c]) => Math.abs(c.x - x) > 45))
    .sort(([a], [b]) => draft.random(a, 302) - draft.random(b, 302) || a - b);
  for (const [id, hideout] of empty.slice(0, crowds.length)) {
    hideout.people = 1 + Math.floor(draft.random(id, 303) * HIDING.most);
    hideout.found = false;
  }
}

/** The crowd that somebody in there can hear, if there is one with room for more. */
function whoCalls(draft: Draft, { x }: Hideout): [EntityId, Crowd] | undefined {
  return draft
    .all('crowd')
    .filter(([id, crowd]) => {
      const count = peopleOf(draft, id).length;
      const slow = Math.abs(crowd.vx) < HIDING.slow;
      return slow && count > 0 && count < CROWD.most && Math.abs(crowd.x - x) < HIDING.near;
    })
    .sort(([a, one], [b, two]) => Math.abs(one.x - x) - Math.abs(two.x - x) || a - b)[0];
}

export function runHideouts(draft: Draft): void {
  for (const [id, hideout] of draft.all('hideout')) {
    if (hideout.people === 0) {
      hideout.called = 0;
      continue;
    }
    if (!hideout.found) guard(draft, id, hideout);
    const caller = whoCalls(draft, hideout);
    if (!caller) {
      hideout.called = Math.max(0, hideout.called - 1);
      continue;
    }
    hideout.called++;
    if (hideout.called < HIDING.calls) continue;
    hideout.called = HIDING.calls - HIDING.next;
    hideout.people--;
    const [owner] = caller;
    const others = peopleOf(draft, owner).map(([, person]) => person);
    const at = { x: hideout.x, z: atOffset(hideout.x, HIDING.door) };
    draft.add(createPerson(recruit(others, draft.random(id, 304)), owner, at));
  }
}

/** Somebody else has smelled them, too. */
function guard(draft: Draft, id: EntityId, hideout: Hideout): void {
  const near = draft.all('crowd').find(([, { x }]) => Math.abs(x - hideout.x) < HIDING.notices);
  if (!near) return;
  hideout.found = true;
  for (let i = 0; i < HIDING.guards; i++) {
    const x = hideout.x + (i % 2 ? 1 : -1) * (1.5 + draft.random(id, 305 + i));
    const offset = offsetOf(near[1].x, near[1].z) - 1.5;
    draft.add({
      ...{ kind: 'alien', species: 'grey', x, y: heightBeside(x, offset), z: atOffset(x, offset) },
      ...{ vx: 0, vy: 0, vz: 0, right: i % 2 === 0, action: 'free', ticks: 0 },
      ...{
        health: SPECIES.grey.health,
        cooldown: 60,
        part: 'none',
        cause: 'none',
        meal: 0,
        prey: 0,
      },
    });
  }
}
