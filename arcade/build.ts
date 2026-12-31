import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';
import { games } from './games.ts';

/**
 * Builds the landing page, and each game below its own path, into arcade/dist. With VITE_PEERJS_URL the games are p2p
 * only and need no server of ours, so that any place for files will do, such as GitHub Pages.
 */
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const common = { logLevel: 'warn', base: './' } as const; // works below any path

/** Only here is there a page to go back to, so the games themselves do not have this link. */
const wayBack: Plugin = {
  name: 'way-back',
  transformIndexHtml(html) {
    const linked = html.replace(
      /(<form id="lobby".*?)(<\/form>)/s,
      '$1<a href="../">All games</a>$2',
    );
    if (linked === html) throw new Error('No lobby to put the link to all games in');
    return linked;
  },
};

await build({
  ...common,
  root: at('./client'),
  build: { outDir: at('./dist'), emptyOutDir: true },
});
for (const path of Object.keys(games)) {
  process.env.VITE_SERVER_URL = path; // where its rooms are: see `startArcade`
  await build({
    ...common,
    root: at(`../games${path}/client`),
    plugins: [wayBack],
    build: { outDir: at(`./dist${path}`), emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  });
  console.log(`built ${path}`);
}
