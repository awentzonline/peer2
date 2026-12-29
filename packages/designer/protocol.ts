/** What the page and its server tell each other. */

export type Value = number | string | boolean | null;
export type Traits = Record<string, Value>;

export interface Character {
  name: string;
  traits: Traits;
  /** How finely it is made, for generators that can choose. */
  detail?: string;
}

/** The file that a game keeps its characters in; see tools/blender/casting.py. */
export interface Cast {
  /** The Python module that makes them, in tools/blender or the game's own assets/lib. */
  generator: string;
  /** Where the models go, below the game's folder for media. */
  folder: string;
  /** A model with the clips that all of them share, if there is one. */
  moves?: string | null;
  characters: Record<string, Character>;
}

/** One trait as `traits.py` describes it. */
export type Trait = { name: string; group: string; hint: string } & (
  | { kind: 'amount' | 'count'; default: number; low: number; high: number }
  | { kind: 'choice'; default: string; options: string[] }
  | { kind: 'flag'; default: boolean }
  | { kind: 'color'; default: string | null; palette: string[]; optional: boolean }
);

/** Something that random characters can be told to be, and what to call both answers. */
export interface Leaning {
  name: string;
  no: string;
  yes: string;
}

export interface Generator {
  traits: Trait[];
  leanings: Leaning[];
  /** The bone that carries all others. */
  root: string;
  /** The bone to look at from close up. */
  face: string;
}

/** Also in file names, and in Python. */
export const ID = /^[a-z][a-z0-9_]{0,63}$/;
