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
| `npm run build`    | Production client in `games/monsters/client/dist`                                                |
| `npm run assets`   | Make all models, textures and sounds again with Blender (seconds); `-- props` makes only a part  |

One test: `npx vitest run <file>` or `npm run test:e2e -- -g "<name>"`.

## Layout

`packages` is the reusable part and knows no game; the linter rejects imports from `games` there.

- `packages/net`: the network layer, independent of any transport. Binary codecs, delta snapshots,
  prediction, interpolation, clock sync and reconnects. Read [its README](packages/net/README.md)
  before changing how anything travels. No DOM or Node types on purpose: it runs in both.
- `packages/rooms`: how a browser gets into a room. `joinRoom` works for any game; an architecture is
  a `Connector` that opens transports (`websocket.ts`, `p2p.ts`). `signaling.ts` has the messages
  that introduce p2p peers, shared with the server as `@peer/rooms/signaling`.
- `packages/server`: Node WebSocket server for any game. `rooms.ts` runs rooms for client-server
  mode; `signaling.ts` only introduces peers for p2p mode.
- `packages/engine`: what any three.js game needs: `loadAssets` (typed manifest of models, textures,
  HDR environments, sounds and JSON), `Screen` (render loop, one `View` at a time, at a resolution
  that keeps 60 fps), `AnimatedModel`, `Particles`, `Sounds`, `Controls`.

`games/monsters` is Monsters vs. Mob, a side-scrolling beat-'em-up, with everything only it needs:

- `rules`: the game itself, without DOM or Node types. `game.ts` puts together `entities.ts`
  (everything that travels, and its precision), `tuning.ts` (all numbers worth playing with),
  `monster.ts` (players), `villager.ts` (AI), `combat.ts`, `physics.ts` and `stage.ts` (waves).
  `room.ts` exports the `HostedGame` that both the server and `joinRoom` take.
- `client`: Vite and three.js. `manifest.ts` lists the assets, `view/` draws the game and the loading
  scene, `hud.ts` the text on top. Rendering and input never know which architecture is in use.
- `server/main.ts`: starts `packages/server` with this game. Settings: `server/.env.example`.
- `assets`: Blender and Python scripts that make every model, animation, texture and sound. Their
  output in `client/public/media` is committed, so only changing them needs Blender.
- `e2e`: Playwright tests that run the same scenario against each architecture.

A new game is a new folder in `games` with the same parts: a `Game` and its `HostedGame`, a
`main.ts` that calls `startServer`, and a client that calls `joinRoom`. The root scripts name
`@game/monsters`, so give it scripts of its own there, and add it to `typecheck`.

`NetHost` is the central idea: the same class is the authority in the Node process
(client-server) and in the first player's browser (p2p, star topology over WebRTC).

When a p2p host goes away, guests reconnect as after any lost connection. The signaling server lets
one of them host, and it continues from the last snapshot and player list it received (`Handover`).
State that lives outside the entities, such as a score kept in `room.ts`, would be lost: put it in
an entity.

To feel a bad network, add `&lag=80&jitter=30&loss=5` (ms, ms, percent) to a room link. The HUD
shows round trip, loss and prediction corrections, and the frame rate and resolution.

## Rules

- Whatever a second game could use goes in `packages`, the rest in the game's own folder.
- Game logic goes in the game's `rules`. `step` must be pure, and random only through
  `Draft.random`: clients run it again to correct predictions. World states are immutable once created.
- The rules never announce events: `view/game-view.ts` finds out what happened by comparing entities
  with the frame before, and plays sounds and effects for it.
- Drawing pixels is what costs time, not JavaScript: a Retina screen has four times as many. Measure
  rendering changes in a big fight at `deviceScaleFactor: 2`, and keep materials matte (`makeMatte`).
- Attack animations are posed from `actionTicks`, not played. Every strike clip lands at 40% of its
  length, which is where `strikeAt` in `tuning.ts` puts the hit.
- Everything that travels has a codec with a deliberate precision; never send JSON in the game.
- Treat everything received as untrusted. Codecs reject malformed data by throwing `DecodeError`;
  signaling messages are checked in `signaling.ts`.
- A new architecture is a new `Connector` in `packages/rooms`, plus an entry in `e2e`.
- Node runs the TypeScript sources directly, so use `.ts` import extensions and no enums,
  namespaces or parameter properties.

## Workflow

- Commit each coherent, working change without asking. Do not push unless asked.
- Before committing, run `npm run check`; also run `npm run test:e2e` after changes to
  networking, a client or the server.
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
