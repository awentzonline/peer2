import { simplify, type Work } from './simplify.ts';

// Rejections do not reach the page as errors by themselves, but as an answer without levels.
self.onmessage = async ({ data }: MessageEvent<Work>) => {
  self.postMessage(await simplify(data).catch((cause) => String(cause)));
};
