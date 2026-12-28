import { asset, type Loaded } from '@peer/engine';

const media = (file: string) => `${import.meta.env.BASE_URL}media/${file}`;

/** Every file the game needs. The files come from the scripts in /assets. */
export const manifest = {
  car: asset.model(media('car.glb')),
  stadium: asset.model(media('stadium.glb')),

  dirt: asset.texture(media('dirt.jpg')),
  sky: asset.texture(media('sky.jpg')),

  engine: asset.sound(media('engine.wav')),
  skid: asset.sound(media('skid.wav')),
  crowd: asset.sound(media('crowd.wav')),
  fire: asset.sound(media('fire.wav')),
  horn: asset.sound(media('horn.wav')),
  crash: asset.sound(media('crash.wav')),
  bump: asset.sound(media('bump.wav')),
  clank: asset.sound(media('clank.wav')),
  explosion: asset.sound(media('explosion.wav')),
  land: asset.sound(media('land.wav')),
  cheer: asset.sound(media('cheer.wav')),
  beep: asset.sound(media('beep.wav')),
  go: asset.sound(media('go.wav')),
};

export type GameAssets = Loaded<typeof manifest>;
