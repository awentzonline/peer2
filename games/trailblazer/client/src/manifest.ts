import { asset, type Loaded } from '@peer/engine';

const media = (file: string) => `${import.meta.env.BASE_URL}media/${file}`;

/** Every file the game needs. The files come from the scripts in /assets. */
export const manifest = {
  trailblazer: asset.model(media('trailblazer.glb')),
  farmer: asset.model(media('farmer.glb')),
  mother: asset.model(media('mother.glb')),
  smith: asset.model(media('smith.glb')),
  widow: asset.model(media('widow.glb')),
  elder: asset.model(media('elder.glb')),
  girl: asset.model(media('girl.glb')),
  boy: asset.model(media('boy.glb')),
  bandit: asset.model(media('bandit.glb')),

  bison: asset.model(media('bison.glb')),
  deer: asset.model(media('deer.glb')),
  rabbit: asset.model(media('rabbit.glb')),
  wolf: asset.model(media('wolf.glb')),
  bear: asset.model(media('bear.glb')),
  snake: asset.model(media('snake.glb')),
  ox: asset.model(media('ox.glb')),

  props: asset.model(media('props.glb')),
  scenery: asset.model(media('scenery.glb')),

  ground: asset.texture(media('ground.jpg')),
  ripples: asset.texture(media('ripples.jpg')),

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

export type GameAssets = Loaded<typeof manifest>;
export type SoundName = {
  [K in keyof GameAssets]: GameAssets[K] extends AudioBuffer ? K : never;
}[keyof GameAssets];
