export const now = () => performance.now();

/**
 * Calls `tick` about every 5 ms, also while the page is in the background: browsers slow down
 * timers of hidden pages to one per second, but not those of workers.
 */
export function startTicker(tick: () => void): () => void {
  const source = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 5)']));
  const worker = new Worker(source);
  URL.revokeObjectURL(source);
  worker.onmessage = tick;
  return () => worker.terminate();
}
