/**
 * Does one thing at a time, and skips whatever is outdated by the time it could start: for work that
 * takes longer than it takes to move a slider.
 */
export function latestOnly<T>(work: (value: T) => Promise<void>): (value: T) => void {
  let next: { value: T } | undefined;
  let busy = false;
  return async (value) => {
    next = { value };
    if (busy) return;
    busy = true;
    while (next) {
      const { value } = next;
      next = undefined;
      await work(value);
    }
    busy = false;
  };
}
