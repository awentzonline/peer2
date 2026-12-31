/**
 * Seen from the side, right is ahead. Seen from behind, it is where to steer. For up and down it is the
 * other way round. What is held while the
 * camera swings keeps its meaning until it is let go, or everybody would drive off the road there.
 */
export class Sideways {
  readonly #steers = new Map<string, boolean>();

  /** `value` of what is held, from -1 to 1, as what it means now. */
  read(name: string, value: number, behind: boolean): { drive: number; steer: number } {
    if (value === 0) {
      this.#steers.delete(name);
      return { drive: 0, steer: 0 };
    }
    const steers = this.#steers.get(name) ?? behind;
    this.#steers.set(name, steers);
    return steers ? { drive: 0, steer: value } : { drive: value, steer: 0 };
  }
}
