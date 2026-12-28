# cl-peer2

Experiments with 3D multiplayer browser games over two network architectures: client-server
and peer-to-peer. TypeScript everywhere, npm workspaces, no build step except for the client.

## Commands

Run `nvm use` first in every new shell (`. ~/.nvm/nvm.sh && nvm use`); the machine default is too old.

| Command            | Purpose                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| `npm run dev`      | Client on http://localhost:5173 and server on port 8787 (override with `PORT` and `SERVER_PORT`) |
| `npm run check`    | Lint, typecheck and unit tests in parallel (seconds)                                             |
| `npm run test:e2e` | Both architectures in real Chrome, on their own ports                                            |
| `npm run fix`      | Format and apply safe lint fixes                                                                 |
| `npm run build`    | Production client in `apps/client/dist`                                                          |

One test: `npx vitest run <file>` or `npx playwright test -g "<name>"`.

## Layout

- `packages/shared`: game rules (`sim.ts`), message types and validation (`protocol.ts`), and the
  room authority (`host.ts`). It has no DOM or Node types on purpose: it runs in both.
- `apps/server`: Node WebSocket server. `game.ts` runs rooms for client-server mode;
  `signaling.ts` only introduces peers for p2p mode.
- `apps/client`: Vite and three.js. `net/` has one file per architecture, both implementing
  `Session` from `net/session.ts`. Rendering and input never know which one is in use.
- `e2e`: Playwright tests that run the same scenario against each architecture.

`GameHost` is the central idea: the same class is the authority in the Node process
(client-server) and in the first player's browser (p2p, star topology over WebRTC).

## Rules

- Game logic goes in `packages/shared` and stays pure and deterministic. World states are
  immutable once created.
- Treat every network message as untrusted: validate it in `protocol.ts` before use.
- A new architecture is a new file in `net/` that implements `Session`, plus an entry in `e2e`.
- Node runs the TypeScript sources directly, so use `.ts` import extensions and no enums,
  namespaces or parameter properties.

## Workflow

- Commit each coherent, working change without asking. Do not push unless asked.
- Before committing, run `npm run check`; also run `npm run test:e2e` after changes to
  networking, the client or the server.
- Update this file when a command, the layout or a rule changes.

## Known limits

- p2p: the room ends when the host leaves (no host migration), and browsers slow the host's
  timer to about one tick per second while its tab is in the background.
- p2p across the internet needs `VITE_ICE_URL` (see `apps/client/.env.example`). Strict NATs
  need a TURN server, and TURN credentials are not supported yet.
- p2p on a local network relies on mDNS. If peers stay on "Connecting…", check that the OS lets
  the browser access the local network. The e2e tests turn mDNS off.
- There is no client prediction: your own movement waits for a round trip.
- Data channels are reliable and ordered; unordered snapshots would suit poor networks better.
