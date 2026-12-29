import type { Character, Traits } from '../../protocol.ts';

/** Edits of one character, which can be undone. */
export class Draft {
  readonly #steps: Character[];
  #at = 0;
  /** As it is in the game; `undefined` for somebody new. */
  #saved: Character | undefined;

  constructor(character: Character, isSaved: boolean) {
    this.#steps = [character];
    this.#saved = isSaved ? character : undefined;
  }

  get now(): Character {
    const now = this.#steps[this.#at];
    if (!now) throw new Error('A draft always has a step');
    return now;
  }

  get isNew(): boolean {
    return this.#saved === undefined;
  }

  get isChanged(): boolean {
    return !this.#saved || !isEqual(this.#saved, this.now);
  }

  get canUndo(): boolean {
    return this.#at > 0;
  }

  get canRedo(): boolean {
    return this.#at < this.#steps.length - 1;
  }

  change(character: Character): void {
    if (isEqual(character, this.now)) return;
    this.#steps.splice(++this.#at, Infinity, character);
  }

  undo(): void {
    if (this.canUndo) this.#at--;
  }

  redo(): void {
    if (this.canRedo) this.#at++;
  }

  /** `character` is in the game now. There may be newer edits. */
  markSaved(character: Character): void {
    this.#saved = character;
  }
}

const isEqual = (a: Character, b: Character) => a.name === b.name && isSame(a.traits, b.traits);

export function isSame(a: Traits, b: Traits): boolean {
  const names = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...names].every((name) => a[name] === b[name]);
}

/** The first id like this one, with another number, that nobody has. */
export function freeId(like: string, taken: Iterable<string>): string {
  const known = new Set(taken);
  const kind = kindOf(like);
  for (let i = 0; ; i++) if (!known.has(`${kind}_${i}`)) return `${kind}_${i}`;
}

/** `pioneer` for `pioneer_12`. */
export const kindOf = (id: string): string => id.replace(/_\d+$/, '');
