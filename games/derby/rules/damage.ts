import { hash } from '@peer/net';
import type { Car, Dents, Zone } from './entities.ts';
import { BODY, ENGINE } from './tuning.ts';

export type WheelState = 'good' | 'flat' | 'gone';
export const WHEELS = ['frontLeft', 'frontRight', 'rearLeft', 'rearRight'] as const;
export type WheelName = (typeof WHEELS)[number];
export const PANELS = [
  'hood',
  'trunk',
  'doorLeft',
  'doorRight',
  'bumperFront',
  'bumperRear',
] as const;
export type Panel = (typeof PANELS)[number];

/** How much of what damage tears each panel off. */
const PANEL_LIMITS: Record<Panel, { limit: number; of: (dents: Dents) => number }> = {
  bumperFront: { limit: 20, of: (d) => (d.frontLeft + d.frontRight) / 2 },
  hood: { limit: 42, of: (d) => (d.frontLeft + d.frontRight) / 2 },
  bumperRear: { limit: 18, of: (d) => (d.rearLeft + d.rearRight) / 2 },
  trunk: { limit: 38, of: (d) => (d.rearLeft + d.rearRight) / 2 },
  doorLeft: { limit: 34, of: (d) => d.left },
  doorRight: { limit: 34, of: (d) => d.right },
};
const WHEEL_LIMITS = { flat: 36, gone: 60 };

/** No two cars fall apart in quite the same way. */
const luck = (slot: number, part: number) => (hash(slot, part, 77) - 0.5) * 16;

export function wheelState({ dents, slot }: Car, wheel: WheelName): WheelState {
  const suffered = dents[wheel] + luck(slot, WHEELS.indexOf(wheel));
  return suffered > WHEEL_LIMITS.gone ? 'gone' : suffered > WHEEL_LIMITS.flat ? 'flat' : 'good';
}

export function hasPanel({ dents, slot }: Car, panel: Panel): boolean {
  const { limit, of } = PANEL_LIMITS[panel];
  return of(dents) + luck(slot, 10 + PANELS.indexOf(panel)) < limit;
}

export const isBurning = ({ engine }: Car): boolean => engine > 0 && engine < ENGINE.burning;

/** It will never move again under its own power. */
export const isOut = (car: Car): boolean =>
  car.engine === 0 || WHEELS.every((wheel) => wheelState(car, wheel) === 'gone');

/** Part of the engine's power that is left; it stutters when badly damaged. */
export function enginePower({ engine, slot }: Car, tick: number): number {
  if (engine === 0) return 0;
  const misfires = engine < 45 && hash(Math.floor(tick / 4), slot, 5) > 0.55 + engine / 100;
  return (ENGINE.limp + (1 - ENGINE.limp) * (engine / 100)) * (misfires ? 0.15 : 1);
}

/** Which zones a hit at this point of the car lands on, and how it divides. */
export function zonesAt(x: number, z: number): [Zone, number][] {
  const side = x / BODY.halfWidth;
  if (Math.abs(z) < 0.75) return [[side > 0 ? 'left' : 'right', 1]];
  const leftShare = Math.max(0, Math.min(1, 0.5 + side * 0.75));
  const [left, right] =
    z > 0 ? (['frontLeft', 'frontRight'] as const) : (['rearLeft', 'rearRight'] as const);
  const zones: [Zone, number][] = [
    [left, leftShare],
    [right, 1 - leftShare],
  ];
  return zones.filter(([, share]) => share > 0);
}
