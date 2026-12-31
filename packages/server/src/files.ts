import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  ...{ '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' },
  ...{ '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' },
  ...{ '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary' },
  ...{ '.wav': 'audio/wav', '.mp3': 'audio/mpeg' },
};

/** Answers with a file from a folder that Vite has built, and never with one from anywhere else. */
export async function serveFiles(
  folder: string,
  { method, url = '/', headers }: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const refuse = (code: number) => response.writeHead(code).end();
  if (method !== 'GET' && method !== 'HEAD') return void refuse(405);
  const [path = '/', query] = url.split('?', 2);
  let name: string;
  try {
    name = decodeURIComponent(path);
  } catch {
    return void refuse(400);
  }
  const root = resolve(folder);
  const wanted = resolve(root, `.${name}`);
  if (name.includes('\0') || (wanted !== root && !wanted.startsWith(root + sep))) {
    return void refuse(404);
  }

  const found = await stat(wanted).catch(() => undefined);
  if (found?.isDirectory() && !name.endsWith('/')) {
    // Or whatever the page refers to would be looked for next to the folder. Starting with one
    // slash, or it could lead to another server.
    const to = `/${path.replace(/^\/+/, '')}/${query ? `?${query}` : ''}`;
    return void response.writeHead(302, { location: to }).end();
  }
  const file = found?.isDirectory() ? resolve(wanted, 'index.html') : wanted;
  const { size, mtimeMs } = (await stat(file).catch(() => undefined)) ?? {};
  if (size === undefined || mtimeMs === undefined || name.endsWith('/') !== (file !== wanted)) {
    return void refuse(404);
  }

  const etag = `"${size.toString(36)}-${Math.round(mtimeMs).toString(36)}"`;
  // Vite puts a hash of the content into the names of these.
  const forever = name.includes('/assets/');
  const caching = {
    etag,
    'cache-control': forever ? 'public, max-age=31536000, immutable' : 'no-cache',
  };
  if (headers['if-none-match'] === etag) return void response.writeHead(304, caching).end();
  response.writeHead(200, {
    ...{ ...caching, 'content-length': size, 'x-content-type-options': 'nosniff' },
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
  });
  if (method === 'HEAD') return void response.end();
  createReadStream(file)
    .on('error', () => response.destroy())
    .pipe(response);
}
