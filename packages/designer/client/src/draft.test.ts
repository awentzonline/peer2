import { expect, test } from 'vitest';
import { Draft, freeId } from './draft.ts';
import { latestOnly } from './latest.ts';

const ann = { name: 'Ann', traits: { fat: 0.2, vest: null } };
const withFat = (fat: number) => ({ ...ann, traits: { ...ann.traits, fat } });

test('edits can be undone and redone until there is a new one', () => {
  const draft = new Draft(ann, true);
  draft.change(withFat(0.5));
  draft.change(withFat(0.5)); // not a step
  draft.change(withFat(0.9));
  draft.undo();
  expect(draft.now.traits.fat).toBe(0.5);
  draft.redo();
  expect(draft.now.traits.fat).toBe(0.9);
  draft.undo();
  draft.change(withFat(0.1));
  expect(draft.canRedo).toBe(false);
  draft.undo();
  draft.undo();
  expect(draft.canUndo).toBe(false);
  expect(draft.isChanged).toBe(false);
});

test('a draft knows what the game has', () => {
  const draft = new Draft(ann, false);
  expect(draft.isNew && draft.isChanged).toBe(true);
  // An edit while it was being saved.
  draft.change(withFat(1));
  draft.markSaved(ann);
  expect(draft.isNew).toBe(false);
  expect(draft.isChanged).toBe(true);
  draft.undo();
  expect(draft.isChanged).toBe(false);
});

test('new ids go on counting where there is room', () => {
  expect(freeId('scout_4', ['scout_0', 'scout_1', 'scout_3', 'bandit_2'])).toBe('scout_2');
  expect(freeId('person_0', [])).toBe('person_0');
});

test('only the latest of many requests is done after the first', async () => {
  const done: number[] = [];
  const request = latestOnly(async (value: number) => {
    await Promise.resolve();
    done.push(value);
  });
  for (let i = 0; i < 10; i++) request(i);
  await new Promise((resolve) => setTimeout(resolve));
  expect(done).toEqual([0, 9]);
});
