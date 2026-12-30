import { expect, test } from 'vitest';
import { describe } from './meter.ts';

test('sums up times by the usual one and the worst', () => {
  expect(describe([4, 90, 2, 3, 5])).toBe('4.0 ms, worst 90 ms');
  expect(describe([])).toBe('unknown');
});
