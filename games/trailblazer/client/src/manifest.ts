import { type Asset, asset, type Loaded } from '@peer/engine';

const media = (file: string) => `${import.meta.env.BASE_URL}media/${file}`;

/** Every file the game needs, except for the people. The files come from the scripts in /assets. */
const files = {
  /** The clips for all of them. */
  moves: asset.model(media('people/moves.glb')),

  bison: asset.model(media('bison.glb')),
  deer: asset.model(media('deer.glb')),
  rabbit: asset.model(media('rabbit.glb')),
  wolf: asset.model(media('wolf.glb')),
  bear: asset.model(media('bear.glb')),
  snake: asset.model(media('snake.glb')),
  ox: asset.model(media('ox.glb')),

  props: asset.model(media('props.glb')),
  wagon: asset.model(media('wagon.glb')),
  gore: asset.model(media('gore.glb')),
  scenery: asset.model(media('scenery.glb')),

  ground: asset.texture(media('ground.jpg')),
  ripples: asset.texture(media('ripples.jpg')),
  clouds: asset.dataTexture(media('clouds.jpg')),

  shot: asset.sound(media('shot.wav')),
  reload: asset.sound(media('reload.wav')),
  thump: asset.sound(media('thump.wav')),
  bite: asset.sound(media('bite.wav')),
  hurt: asset.sound(media('hurt.wav')),
  scream: asset.sound(media('scream.wav')),
  howl: asset.sound(media('howl.wav')),
  growl: asset.sound(media('growl.wav')),
  rattle: asset.sound(media('rattle.wav')),
  moo: asset.sound(media('moo.wav')),
  splash: asset.sound(media('splash.wav')),
  plant: asset.sound(media('plant.wav')),
  retch: asset.sound(media('retch.wav')),
  squits: asset.sound(media('squits.wav')),
  cough: asset.sound(media('cough.wav')),
  splat: asset.sound(media('splat.wav')),
  squelch: asset.sound(media('squelch.wav')),
  crunch: asset.sound(media('crunch.wav')),
  gush: asset.sound(media('gush.wav')),
  burp: asset.sound(media('burp.wav')),
  cut: asset.sound(media('cut.wav')),
  hooves: asset.sound(media('hooves.wav')),
  river: asset.sound(media('river.wav')),
  wind: asset.sound(media('wind.wav')),
  fire: asset.sound(media('fire.wav')),
  crickets: asset.sound(media('crickets.wav')),
  departure: asset.sound(media('departure.wav')),
  arrival: asset.sound(media('arrival.wav')),
  dirge: asset.sound(media('dirge.wav')),
  chime: asset.sound(media('chime.wav')),
  warning: asset.sound(media('warning.wav')),
};

type Somebody = `${'pioneer' | 'scout' | 'bandit'}_${number}`;

/** Everybody has a model of their own: see assets/cast.json. */
const crowd = (kind: 'pioneer' | 'scout' | 'bandit', count: number) =>
  Array.from({ length: count }, (_, i): [Somebody, Asset<'model'>] => {
    return [`${kind}_${i}`, asset.model(media(`people/${kind}_${i}.glb`))];
  });
const people = [...crowd('pioneer', 24), ...crowd('scout', 6), ...crowd('bandit', 3)];

export const manifest: typeof files & Record<Somebody, Asset<'model'>> = {
  ...files,
  ...Object.fromEntries(people),
};

export type GameAssets = Loaded<typeof manifest>;
type Files = Loaded<typeof files>;
export type SoundName = {
  [K in keyof Files]: Files[K] extends AudioBuffer ? K : never;
}[keyof Files];
