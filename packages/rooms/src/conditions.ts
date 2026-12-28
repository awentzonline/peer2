import type { NetworkConditions } from '@peer/net';

/** Reads which bad network to imitate from a link: `lag=80&jitter=30&loss=5` (ms, ms, percent). */
export function readConditions(params: URLSearchParams): NetworkConditions | undefined {
  if (!['lag', 'jitter', 'loss'].some((name) => params.has(name))) return undefined;
  const read = (name: string) => Math.max(0, Number(params.get(name)) || 0);
  return {
    latencyMs: read('lag'),
    jitterMs: read('jitter'),
    loss: Math.min(0.9, read('loss') / 100),
    duplicates: 0,
  };
}
