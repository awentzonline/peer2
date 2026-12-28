import { afterEach, expect, test, vi } from 'vitest';
import { AssetError, asset, loadAssets } from './assets.ts';

/** Serves these files, in place of the network. */
function serve(answer: (url: string) => Response) {
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url);
    return answer(url);
  });
  return requests;
}
afterEach(() => vi.unstubAllGlobals());

const json = (value: unknown) => {
  const body = JSON.stringify(value);
  return new Response(body, { headers: { 'content-length': String(body.length) } });
};

test('loads everything under the names of the manifest, and reports progress', async () => {
  serve((url) => json({ url }));
  const seen: number[] = [];
  const loaded = await loadAssets(
    { level: asset.json('/level.json'), texts: asset.json('/en.json') },
    { onProgress: ({ fraction }) => seen.push(fraction) },
  );
  expect(loaded).toEqual({ level: { url: '/level.json' }, texts: { url: '/en.json' } });
  expect(seen).toEqual(seen.toSorted((a, b) => a - b));
  expect(seen.at(-1)).toBe(1);
});

test('tries again after a failure', async () => {
  let attempt = 0;
  const requests = serve(() => (++attempt < 3 ? new Response('', { status: 503 }) : json('ok')));
  expect(await loadAssets({ a: asset.json('/a.json') }, { retryMs: 1 })).toEqual({ a: 'ok' });
  expect(requests).toHaveLength(3);
});

test('names every file that cannot be loaded, and does not retry missing ones', async () => {
  const requests = serve((url) => {
    if (url === '/gone.json') return new Response('', { status: 404 });
    // What a development server answers when a file does not exist.
    if (url === '/typo.json') {
      return new Response('<html>', { headers: { 'content-type': 'text/html' } });
    }
    return url === '/broken.json' ? new Response('{') : json('ok');
  });
  const files = ['/gone.json', '/typo.json', '/broken.json', '/fine.json'];
  const manifest = Object.fromEntries(files.map((url) => [url, asset.json(url)]));
  const error = await loadAssets(manifest, { attempts: 2, retryMs: 1 }).catch((e) => e);
  expect(error).toBeInstanceOf(AssetError);
  expect(error.failures.map(({ url }: { url: string }) => url).sort()).toEqual([
    '/broken.json',
    '/gone.json',
    '/typo.json',
  ]);
  expect(requests).toHaveLength(5);
});
