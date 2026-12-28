# cl-peer2

Experiments with 3D multiplayer browser games over two network architectures: client-server
and peer-to-peer. TypeScript everywhere, npm workspaces, no build step except for the client.

## Commands

Run `nvm use` first in every new shell (`. ~/.nvm/nvm.sh && nvm use`); the machine default is too old.

| Command            | Purpose                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| `npm run dev`      | Client on http://localhost:5173 and server on port 8787 (override with `PORT` and `SERVER_PORT`) |
| `npm run check`    | Lint, typecheck and unit tests in parallel (seconds)                                             |
| `npm run test:e2e` | Both architectures in real Chrome. Stop `npm run dev` first: Vite allows one per project         |
| `npm run fix`      | Format and apply safe lint fixes                                                                 |
| `npm run build`    | Production client in `apps/client/dist`                                                          |
| `npm run assets`   | Make all models, textures and sounds again with Blender (seconds); `assets/build.sh` has options |

One test: `npx vitest run <file>` or `npx playwright test -g "<name>"`.

## Layout

- `packages/net`: the network layer, independent of this game and of any transport. Binary codecs,
  delta snapshots, prediction, interpolation, clock sync and reconnects. Read
  [its README](packages/net/README.md) before changing how anything travels.
- `packages/shared`: the game itself, a side-scrolling beat-'em-up, plus the room (`room.ts`) and
  the p2p introduction messages (`signaling.ts`). `game.ts` puts these together: `entities.ts`
  (everything that travels, and its precision), `tuning.ts` (all numbers worth playing with),
  `monster.ts` (players), `villager.ts` (AI), `combat.ts`, `physics.ts`, `stage.ts` (waves).
- `net` and `shared` have no DOM or Node types on purpose: they run in both.
- `packages/engine`: what any three.js game needs, independent of this one: `loadAssets` (typed
  manifest of models, textures, HDR environments, sounds and JSON), `LoadingView`, `Screen` (render
  loop, one `View` at a time, at a resolution that keeps 60 fps), `AnimatedModel`, `Particles`,
  `Sounds`.
- `assets`: Blender and Python scripts that make every model, animation, texture and sound. Their
  output in `apps/client/public/media` is committed, so only changing them needs Blender.
- `apps/server`: Node WebSocket server. `game.ts` runs rooms for client-server mode;
  `signaling.ts` only introduces peers for p2p mode. Settings: `apps/server/.env.example`.
- `apps/client`: Vite and three.js. `manifest.ts` lists the assets, `view/` draws the game,
  `hud.ts` the text on top. `net/session.ts` joins a room; an architecture is a
  `Connector` that opens transports (`websocket.ts`, `p2p.ts`). Rendering and input never know which one is in use.
- `e2e`: Playwright tests that run the same scenario against each architecture.

`NetHost` is the central idea: the same class is the authority in the Node process
(client-server) and in the first player's browser (p2p, star topology over WebRTC).

When a p2p host goes away, guests reconnect as after any lost connection. The signaling server lets
one of them host, and it continues from the last snapshot and player list it received (`Handover`).
State that lives outside the entities, such as a score kept in `room.ts`, would be lost: put it in
an entity.

To feel a bad network, add `&lag=80&jitter=30&loss=5` (ms, ms, percent) to a room link. The HUD
shows round trip, loss and prediction corrections, and the frame rate and resolution.

## Rules

- Game logic goes in `packages/shared`. `step` must be pure, and random only through
  `Draft.random`: clients run it again to
  correct predictions. World states are immutable once created.
- The rules never announce events: `view/game-view.ts` finds out what happened by comparing entities
  with the frame before, and plays sounds and effects for it.
- Drawing pixels is what costs time, not JavaScript: a Retina screen has four times as many. Measure
  rendering changes in a big fight at `deviceScaleFactor: 2`, and keep materials matte (`makeMatte`).
- Attack animations are posed from `actionTicks`, not played. Every strike clip lands at 40% of its
  length, which is where `strikeAt` in `tuning.ts` puts the hit.
- Everything that travels has a codec with a deliberate precision; never send JSON in the game.
- Treat everything received as untrusted. Codecs reject malformed data by throwing `DecodeError`;
  signaling messages are checked in `signaling.ts`.
- A new architecture is a new `Connector` in `apps/client/src/net`, plus an entry in `e2e`.
- Node runs the TypeScript sources directly, so use `.ts` import extensions and no enums,
  namespaces or parameter properties.

## Workflow

- Commit each coherent, working change without asking. Do not push unless asked.
- Before committing, run `npm run check`; also run `npm run test:e2e` after changes to
  networking, the client or the server.
- Update this file when a command, the layout or a rule changes.

## Known limits

- p2p: when the host leaves, a guest takes over within about a second; after a crash it takes 5 to
  15 seconds. Changes that no guest had received yet are lost. The host can also cheat.
- p2p: if some players lose the host and others do not, while the host is also cut off from the
  signaling server, the room can split in two.
- p2p across the internet needs `STUN_URL`, and `TURN_URL` for strict NATs, on the server. Neither
  has been tried against real STUN or TURN servers yet.
- p2p on a local network relies on mDNS. If peers stay on "Connecting…", check that the OS lets
  the browser access the local network. The e2e tests turn mDNS off.
- The loader has no Draco or KTX2 support; models may use meshopt compression.
- Every client gets the whole world (no interest management), and the host does not rewind for
  shots (no lag compensation).
