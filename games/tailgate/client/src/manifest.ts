import { asset, type Loaded } from '@peer/engine';

const media = (file: string) => `${import.meta.env.BASE_URL}media/${file}`;
const person = (name: string) => asset.model(media(`people/${name}.glb`));

const sounds = {
  engine: asset.sound(media('engine.wav')),
  crash: asset.sound(media('crash.wav')),
  clank: asset.sound(media('clank.wav')),
  land: asset.sound(media('land.wav')),
  horn: asset.sound(media('horn.wav')),
  rifle: asset.sound(media('rifle.wav')),
  shotgun: asset.sound(media('shotgun.wav')),
  ak: asset.sound(media('ak.wav')),
  revolver: asset.sound(media('revolver.wav')),
  launch: asset.sound(media('launch.wav')),
  explosion: asset.sound(media('explosion.wav')),
  ping: asset.sound(media('ping.wav')),
  zap: asset.sound(media('zap.wav')),
  beam: asset.sound(media('beam.wav')),
  pop: asset.sound(media('pop.wav')),
  hum: asset.sound(media('hum.wav')),
  fire: asset.sound(media('fire.wav')),
  yeehaw: asset.sound(media('yeehaw.wav')),
  holler: asset.sound(media('holler.wav')),
  scream: asset.sound(media('scream.wav')),
  squeal: asset.sound(media('squeal.wav')),
  gibber: asset.sound(media('gibber.wav')),
  banjo: asset.sound(media('banjo.wav')),
  strum: asset.sound(media('strum.wav')),
  alarm: asset.sound(media('alarm.wav')),
  crickets: asset.sound(media('crickets.wav')),
  splat: asset.sound(media('splat.wav')),
  crunch: asset.sound(media('crunch.wav')),
  gush: asset.sound(media('gush.wav')),
  squelch: asset.sound(media('squelch.wav')),
  bite: asset.sound(media('bite.wav')),
  retch: asset.sound(media('retch.wav')),
  cough: asset.sound(media('cough.wav')),
  squits: asset.sound(media('squits.wav')),
  burp: asset.sound(media('burp.wav')),
};

/** Every file the game needs. The files come from the scripts in /assets. */
export const manifest = {
  truck: asset.model(media('truck.glb')),
  grey: asset.model(media('grey.glb')),
  aliens: asset.model(media('aliens.glb')),
  props: asset.model(media('props.glb')),
  scenery: asset.model(media('scenery.glb')),
  gore: asset.model(media('gore.glb')),
  slime: asset.model(media('slime.glb')),
  moves: person('moves'),
  ...{ cousin_0: person('cousin_0'), cousin_1: person('cousin_1'), cousin_2: person('cousin_2') },
  ...{ cousin_3: person('cousin_3'), cousin_4: person('cousin_4'), cousin_5: person('cousin_5') },
  ...{ cousin_6: person('cousin_6'), cousin_7: person('cousin_7'), cousin_8: person('cousin_8') },

  dirt: asset.texture(media('dirt.jpg')),
  field: asset.texture(media('field.jpg')),
  sky: asset.texture(media('sky.jpg')),
  ...sounds,
};

export type GameAssets = Loaded<typeof manifest>;
export type SoundName = keyof typeof sounds;
