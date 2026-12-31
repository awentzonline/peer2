import { asset, type Loaded } from '@peer/engine';

const media = (file: string) => `${import.meta.env.BASE_URL}media/${file}`;
const person = (name: string) => asset.model(media(`people/${name}.glb`));

const sounds = {
  whoosh: asset.sound(media('whoosh.wav')),
  punch: asset.sound(media('punch.wav')),
  slam: asset.sound(media('slam.wav')),
  clatter: asset.sound(media('clatter.wav')),
  pickup: asset.sound(media('pickup.wav')),
  ignite: asset.sound(media('ignite.wav')),
  fire: asset.sound(media('fire.wav')),
  groan: asset.sound(media('groan.wav')),
  roar: asset.sound(media('roar.wav')),
  shout1: asset.sound(media('shout1.wav')),
  shout2: asset.sound(media('shout2.wav')),
  scream: asset.sound(media('scream.wav')),
  bell: asset.sound(media('bell.wav')),
  splat: asset.sound(media('splat.wav')),
  crunch: asset.sound(media('crunch.wav')),
  gush: asset.sound(media('gush.wav')),
  squelch: asset.sound(media('squelch.wav')),
  bite: asset.sound(media('bite.wav')),
  retch: asset.sound(media('retch.wav')),
};

/** Every file the game needs. The files come from the scripts in /assets. */
export const manifest = {
  ...{ monster_0: person('monster_0'), monster_1: person('monster_1') },
  ...{ monster_2: person('monster_2'), monster_3: person('monster_3') },
  ...{ villager_0: person('villager_0'), villager_1: person('villager_1') },
  ...{ villager_2: person('villager_2'), villager_3: person('villager_3') },
  ...{ villager_4: person('villager_4'), villager_5: person('villager_5') },
  ...{ villager_6: person('villager_6'), villager_7: person('villager_7') },
  ...{ villager_8: person('villager_8'), villager_9: person('villager_9') },
  moves: person('moves'),
  gore: asset.model(media('gore.glb')),
  ichor: asset.model(media('ichor.glb')),
  weapons: asset.model(media('weapons.glb')),
  village: asset.model(media('village.glb')),

  cobbles: asset.texture(media('cobbles.jpg')),
  grass: asset.texture(media('grass.jpg')),
  sky: asset.texture(media('sky.jpg')),
  ...sounds,
};

export type GameAssets = Loaded<typeof manifest>;
export type SoundName = keyof typeof sounds;
