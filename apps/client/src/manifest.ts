import { asset, type Loaded } from '@peer/engine';

const media = (file: string) => `${import.meta.env.BASE_URL}media/${file}`;

/** Every file the game needs. The files come from the scripts in /assets. */
export const manifest = {
  monster: asset.model(media('monster.glb')),
  farmer: asset.model(media('farmer.glb')),
  smith: asset.model(media('smith.glb')),
  widow: asset.model(media('widow.glb')),
  weapons: asset.model(media('weapons.glb')),
  village: asset.model(media('village.glb')),

  cobbles: asset.texture(media('cobbles.jpg')),
  grass: asset.texture(media('grass.jpg')),
  sky: asset.texture(media('sky.jpg')),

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
};

export type GameAssets = Loaded<typeof manifest>;
