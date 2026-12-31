import type { EntityId } from '@peer/net';
import { type Draft, isStanding } from './draft.ts';
import type { Monster, Stage, Weapon } from './entities.ts';
import {
  ARENA_HALF_WIDTH,
  EXTRA_PER_PLAYER,
  KO_TICKS,
  LEVEL,
  LOOKS,
  MONSTER,
  TICK_RATE,
  VILLAGER,
  WAVES,
  WEAPONS,
} from './tuning.ts';

const SPAWN_INTERVAL = 26;
const LOST_TICKS = 4 * TICK_RATE;
const WON_TICKS = 9 * TICK_RATE;

/** Runs the level: starts fights, sends in villagers, and decides who has won. */
export function runStage(draft: Draft): void {
  const { stage } = draft;
  stage.ticks = Math.min(1023, stage.ticks + 1);
  for (const [id, { action, actionTicks }] of draft.villagers()) {
    if (action === 'ko' && actionTicks > KO_TICKS) draft.entities.delete(id);
  }

  const monsters = draft.monsters().map(([, monster]) => monster);
  if (monsters.length === 0) return;
  const wave = WAVES[stage.wave];

  if (stage.phase === 'won') {
    if (stage.ticks > WON_TICKS) restart(draft, 0);
  } else if (stage.phase === 'lost') {
    if (stage.ticks > LOST_TICKS) restart(draft, stage.wave);
  } else if (!monsters.some(isStanding)) {
    enter(stage, 'lost');
  } else {
    revive(monsters);
    if (!wave) return enter(stage, 'won');
    if (stage.phase === 'go') {
      if (!monsters.some((monster) => isStanding(monster) && monster.x > wave.x - 4)) return;
      enter(stage, 'fight');
      const size = wave.villagers.length * (1 + EXTRA_PER_PLAYER * (monsters.length - 1));
      stage.toSpawn = Math.min(63, Math.round(size));
    } else {
      fight(draft, wave, monsters);
    }
  }
}

function enter(stage: Stage, phase: Stage['phase']): void {
  stage.phase = phase;
  stage.ticks = 0;
}

function fight(draft: Draft, wave: (typeof WAVES)[number], monsters: Monster[]): void {
  const { stage } = draft;
  const alive = draft.villagers().filter(([, { action }]) => action !== 'ko').length;
  if (stage.toSpawn > 0) {
    if (stage.ticks % SPAWN_INTERVAL !== 0 || alive >= 3 + 2 * monsters.length) return;
    stage.toSpawn--;
    const weapon = wave.villagers[stage.toSpawn % wave.villagers.length] ?? 'none';
    // Mostly from ahead, sometimes from behind.
    const behind = stage.toSpawn % 3 === 2;
    spawnVillager(draft, wave.x + (behind ? -1 : 1) * (ARENA_HALF_WIDTH + 4), weapon);
    return;
  }
  if (alive > 0) return;
  stage.wave++;
  enter(stage, stage.wave < WAVES.length ? 'go' : 'won');
  for (const monster of monsters) {
    if (isStanding(monster)) heal(monster, MONSTER.healPerWave);
  }
}

function spawnVillager(draft: Draft, x: number, weapon: Weapon): void {
  const id = draft.stage.nextId;
  draft.add({
    ...{ kind: 'villager', x, y: 0, z: (draft.random(id) - 0.5) * 2 * LEVEL.halfDepth },
    ...{ vx: 0, vy: 0, vz: 0, right: false, action: 'free', actionTicks: 0 },
    ...{ health: VILLAGER.health, burning: 0, immune: 0, holder: 0, limbOf: 0 },
    ...{ look: id % LOOKS, cause: 'none' },
    ...{ weapon, weaponUses: usesOf(weapon), patience: Math.round(draft.random(id, 1) * 60) },
  });
}

const usesOf = (weapon: Weapon) => (weapon === 'none' ? 0 : WEAPONS[weapon].uses);

function heal(monster: Monster, amount: number): void {
  monster.health = Math.min(MONSTER.health, monster.health + amount);
}

/** While somebody is still standing, the others get up again after a while. */
function revive(monsters: Monster[]): void {
  for (const monster of monsters) {
    if (isStanding(monster) || monster.actionTicks < MONSTER.reviveTicks) continue;
    Object.assign(monster, { action: 'free', actionTicks: 0, immune: 60 });
    heal(monster, 60);
  }
}

function restart(draft: Draft, wave: number): void {
  for (const [id, { kind }] of [...draft.entities]) {
    if (kind === 'villager' || kind === 'item') draft.entities.delete(id);
  }
  draft.stage.wave = wave;
  draft.stage.toSpawn = 0;
  enter(draft.stage, 'go');
  const x = wave === 0 ? LEVEL.start : (WAVES[wave]?.x ?? 0) - 10;
  for (const [id, { score }] of draft.monsters()) {
    draft.entities.set(id, { ...createMonster(id, x), score: wave === 0 ? 0 : score });
  }
  if (wave === 0) layOutWeapons(draft);
}

/** Something to try before the first fight. */
export function layOutWeapons(draft: Draft): void {
  draft.add({
    ...{
      kind: 'item',
      weapon: 'club',
      weaponUses: WEAPONS.club.uses,
      right: true,
      thrower: 0,
      limbOf: 0,
      stuck: false,
      victim: 0,
      second: 0,
    },
    ...{ x: 8, y: 0, z: 1, vx: 0, vy: 0, vz: 0, age: 0 },
  });
}

export function createMonster(id: EntityId, x: number): Monster {
  return {
    ...{ kind: 'monster', x, y: 0, z: ((id % 3) - 1) * 1.2, vx: 0, vy: 0, vz: 0 },
    ...{ right: true, action: 'free', actionTicks: 0, health: MONSTER.health },
    ...{ weapon: 'none', weaponUses: 0, limbOf: 0, burning: 0, immune: 60 },
    ...{ held: { attack: false, grab: false, jump: false }, queued: false, holding: 0, score: 0 },
  };
}
