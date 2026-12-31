# cl-peer2

Experiments with 3D multiplayer browser games over two network architectures: client-server
and peer-to-peer. TypeScript everywhere, npm workspaces, no build step except for the client.

## Commands

Run `nvm use` first in every new shell (`. ~/.nvm/nvm.sh && nvm use`); the machine default is too old.

| Command                   | Purpose                                                                                                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm start`               | Builds all games and serves them with the landing page on http://localhost:5170 (override with `PORT`). Does not notice changes                                                            |
| `npm run dev`             | Client on http://localhost:5173 and server on port 8787 (override with `PORT` and `SERVER_PORT`)                                                                                           |
| `npm run dev:derby`       | The same for the derby game; one of them at a time, or set other ports                                                                                                                     |
| `npm run dev:trailblazer` | The same for Trailblazer                                                                                                                                                                   |
| `npm run dev:tailgate`    | The same for Tailgate                                                                                                                                                                      |
| `npm run check`           | Lint, typecheck and unit tests in parallel (seconds)                                                                                                                                       |
| `npm run test:e2e`        | Both architectures in real Chrome. Stop `npm run dev` first: Vite allows one per project                                                                                                   |
| `npm run fix`             | Format and apply safe lint fixes                                                                                                                                                           |
| `npm run build`           | Production clients in `games/*/client/dist`                                                                                                                                                |
| `npm run assets`          | Make models, textures and sounds of Monsters vs. Mob again with Blender (seconds); `-- props` makes only a part. `assets:derby`, `assets:trailblazer` and `assets:tailgate` for the others |

`npm run design` opens the character designer on http://localhost:5180 (override with `PORT`): change the
people of a game with sliders, see them move, and save them into the game. It needs Blender.

`npm run people -- 12 500` makes up 12 rigged people from seed 500 on and a picture of them (in
`$TMPDIR/people`, or a folder given third), to pick from or to see what a change of the generator does.
With `REDNECK=yes` in front they are the kind that Tailgate needs, with `STYLE=realistic` they are realistic, and with `DETAIL=full` as fine as possible.

`npm run balance -w @game/trailblazer -- <scouts> <seed>` lets computer scouts play a whole journey
(about half a minute) and prints who survived. Run it after changing numbers in its `tuning.ts`.

One test: `npx vitest run <file>` or `npm run test:e2e -- -g "<name>"`. The landing page: `npx playwright test -c arcade`.

The e2e suites of the games run one after another. They share their ports, so a second one started at the same
time refuses to run: together they are too slow and fail. The tests of Trailblazer also run one by one.

## Layout

`packages` is the reusable part and knows no game; the linter rejects imports from `games` there.

- `packages/net`: the network layer, independent of any transport. Binary codecs, delta snapshots,
  prediction, interpolation, clock sync and reconnects. Read [its README](packages/net/README.md)
  before changing how anything travels. No DOM or Node types on purpose: it runs in both.
- `packages/rooms`: how a browser gets into a room. `joinRoom` works for any game; an architecture is
  a `Connector` that opens transports (`websocket.ts`, `p2p.ts`). `signaling.ts` has the messages
  that introduce p2p peers, shared with the server as `@peer/rooms/signaling`.
  `peerjs.ts` introduces them over a PeerJS server instead, where whoever holds the id of the room hosts it.
  The public one only accepts what the PeerJS library would send, so nothing of our own may travel there.
- `packages/server`: Node WebSocket server for any game. `rooms.ts` runs rooms for client-server
  mode; `signaling.ts` only introduces peers for p2p mode.
- `packages/engine`: what any three.js game needs: `loadAssets` (typed manifest of models, textures,
  HDR environments, sounds and JSON), `Screen` (render loop, one `View` at a time, at a resolution
  that keeps 60 fps), `AnimatedModel`, `Particles` (glow, smoke or drops of a liquid), `Sounds` (one-shots and pitched
  loops), `Controls` (keys, gamepads, a captured mouse), `Deformable` (bends a mesh), `Debris` (loose parts),
  `Stains` (puddles on uneven ground, which dry), `Ropes` (soft things that drape over it), `Trails` (skid marks), `createInstances`. `retarget` fits clips to a
  model of another size with the same bones; `AnimatedModel.sever` takes a limb off as its own mesh,
  `hit` finds where a ray meets the skin in its present pose, and `wound` leaves a hole there (`hits.ts`);
  with a `waist` it plays one clip above it and another below, such as aiming while running.
  `Gore` (`gore.ts`) is everything disgusting: blood, wounds, limbs and innards flying about, illness, being eaten. Each
  one has its own colour and set of parts, so a game can have several, such as for people and for aliens. Its `size`
  arguments are compared to people: whatever comes out of a rabbit has to say so. `gut_rope` is no part of the file but
  one of the `Ropes`. `wet.ts` has the shiny material of all of it; keep that to small things. `waving.ts` has those of grass in the wind
  and of leaves, whose backs would be black at night. `parts.ts`
  takes parts off vehicles (`detach`) and gives them another colour (`repaint`).
  `addLevels` gives skinned models simpler versions of themselves, in a worker while the game has
  already started. Each `AnimatedModel` then picks one by its size on the screen, also in shadows. All
  levels are ranges of one index, so whoever reads the triangles of a model has to ask `finest` which.
- `packages/shell`: the page around a game: lobby, loading screen, chat, status and network numbers,
  and their style sheet. A game's `index.html` has to contain the elements that it looks up.

- `packages/designer`: the character designer, a tool and not part of any game. Its server
  (`workshop.ts`) keeps one Blender running, which makes every preview with the same generator as the
  game's own models, in about half a second. It lists the games that have an `assets/cast.json`; saving
  writes that file and the character's .glb. The page knows no traits: `describe` in
  `tools/blender/traits.py` tells it what controls to make.

To use the designer for a game, give it an `assets/cast.json` (`{"generator": "human", "folder": "people",
"characters": {}}`, and `"moves"` with the file of the clips, if there are any) and a script that calls
`make_all`, such as `people.py` of Trailblazer. The generator can also be a module of the game's own in
`assets/lib`; `casting.py` says what it has to have. A new trait is a field with limits in the
dataclass, and turns up in the designer by itself.

`arcade` is the landing page, where people pick a game, and the server for all of them (`npm start`). `games.ts` lists the
games by path, `client/index.html` has their posters, and a test compares both with the folders in `games`. `build.ts` builds each
client into the folder of its path, such as `/derby/`, with a link back to the page in its lobby, and sets `VITE_SERVER_URL` to that path: `startArcade`
in `packages/server` has separate rooms for each. The pictures in `client/src/pictures` are screenshots, 1440 by 900.

`games/monsters` is Monsters vs. Mob, a side-scrolling beat-'em-up, with everything only it needs:

- `rules`: the game itself, without DOM or Node types. `game.ts` puts together `entities.ts`
  (everything that travels, and its precision), `tuning.ts` (all numbers worth playing with),
  `monster.ts` (players), `villager.ts` (AI), `combat.ts`, `physics.ts` and `stage.ts` (waves).
  `room.ts` exports the `HostedGame` that both the server and `joinRoom` take.
- `client`: Vite and three.js. `manifest.ts` lists the assets, `view/` draws the game and the loading
  scene, `hud.ts` the text on top. Rendering and input never know which architecture is in use.
- `server/main.ts`: starts `packages/server` with this game. Settings: `server/.env.example`.
- `assets`: Python scripts that make every model, animation, texture and sound with the helpers in
  `tools/blender`, which `build.sh` there runs. A game's own
  helpers go in `assets/lib`. Their output in `client/public/media` is committed, so only changing them needs Blender.
- Monsters and villagers come from the generator `human.py` (see Trailblazer), and share the clips of `assets/moves.py`.
  Who is who is in `assets/cast.json`; a test compares it with `names.ts`. Monsters go by player, villagers by `look`.
- A villager keeps the `cause` of its death. The rules only store it: `client/src/view/deaths.ts` says what comes off. People
  have the red `gore.glb`, monsters the green `ichor.glb`; a monster loses an arm, and gets a new figure when it is up again.
- `assets/village.py` makes the whole street and the weapons, with `craft.py` and one painted texture: houses are lists of
  fields between timber (`framed`). What is made of the material `Window` is lit from inside. `CHIMNEYS` in `village.ts` has to match it.
- Whoever is held lies in the hands of the monster, wherever these are in its pose (`Actor.lieIn`), not where the rules say.
- `reach` in `tuning.ts` has to match the clips: fists end about 0.8 m ahead. Hands hold weapons with `wield` (`motions.py`), which
  never bends a wrist further than it can: the forearm decides, and the weapon points as closely as possible to where it should.
- With somebody over its head, a monster throws (grab), rips off a limb (attack) or tears them apart (jump). The `arm` or `leg` is a
  weapon like any other, whose `limbOf` says whose it was: `createLimb` in `actor.ts` cuts it off that villager's model.
- A thrown pitchfork is a spear (`SPEAR`): it kills whoever it hits, and is then `stuck` in that `victim`. The item goes where the body goes, and the
  view hangs it on the chest (`Actor.impale`), until somebody picks it up or the body is gone. Whoever the body is
  knocked into is the `second`, and does whatever the first one does from then on. One that misses is `stuck` in the ground.
- Villagers near a death may get sick (`DISGUST`): `vomit` is an action like the others. `actionTicks` stops at 127, so
  `KO_TICKS` has to stay below.
- `e2e`: Playwright tests that run the same scenario against each architecture.

`games/derby` is Last Car Rolling, a demolition derby for up to eight players, with the same parts:

- `rules`: `physics.ts` (springs, tyres, crashes; 4 substeps per tick) moves a `Body` (`body.ts`) over
  the ground of `arena.ts`. `damage.ts` derives everything that is bent, flat or missing from six dent
  values and the engine, so nothing else has to travel. `driver.ts` is the AI, `game.ts` the rounds.
- `client/src/view`: `car-model.ts` bends and sheds parts, `crumple.ts` is the shape of the dents,
  `cameras.ts` has the chase and driver views, `arena.ts` draws the same ground that the rules use.
- All cars are predicted, not only the player's own, or crashes would happen where nobody seems to
  be. A car keeps its last `controls` in the entity for this.
- A car is drawn by its `slot`, not its id: players and computer drivers swap places in it.

`games/trailblazer` is Trailblazer, a co-op trek along the Oregon Trail in third person:

- `rules`: x runs west along the trail, z north. `land.ts` is the country: a function of the place
  and the journey's `seed`, so only the seed travels. `setOut` picks it, before anybody can scout ahead. `journey.ts` has phases and trouble, `train.ts`
  the wagons, `pioneer.ts` the needs and despair of the 24 NPCs, `harm.ts` everything that hurts,
  `tasks.ts` what holding E does; the HUD asks the same `jobFor` for its prompt.
- `rules/solid.ts` makes wagons and forts solid, also for bullets (`bulletReach`). Whoever walks somewhere uses `walkTo` or `wayAlong`,
  which lead around them. Its walls have to match the fort in `assets/props.py`; a test compares them.
- `rules/scout.ts` plays through inputs only, like a player. The tests and `server/balance.ts` use it.
- The dead stay in the world as entities, with their `cause`: for graves and the list at the end.
- Its theme is comic grossness: when in doubt, more of it. The rules only know that the ill stop to
  `vomit`, `cough` and `squat` (`ILLNESS` in `tuning.ts`). Everything else is decoration in
  `client/src/view/gore.ts`: what comes off whom follows from cause of death and entity id. How it looks is in
  the engine's `gore.ts`. `BEASTS` there says how large the innards of each animal are, and what butchering brings out.
- Everybody has a model of their own from the generator in `tools/blender`: `human.py` turns a `Human`
  (numbers, colours, names of clothes, or `Human.random(seed)`) into a skinned mesh with a face,
  Its `style` is a caricature, or `realistic`: then `portrait.py` makes the head, a sculpted surface with
  a painted texture (which multiplies the colours of the points) and single hairs. That surface goes on
  as the neck down into the collar, so that no seam shows. Such a model is about
  1 MB and 27,000 triangles, a caricature a third of that. `DETAILS` there also has `full`, for close-ups:
  2 to 3 times the triangles. A character gets it with `"detail": "full"` in the cast, next to its `traits`.
  It also makes the undead of Monsters vs. Mob: `UNDEAD` skins, `stitches`, `bolts`, a `coat` and hair to match.
  `Human.random` never picks these. The skeleton is always the same, so clips, hats and `sever` work for all. `Human.toned_down` turns a
  caricature into the realistic version of the same person: everybody in the game was made that way.
  `motions.py` has the clips, which are shared through `retarget`: `stance.py` finds the angles that
  put feet on the ground and hands on things. `Skin.weather` bakes soft shadows and dust into the
  colours. `shrink.py` makes the files
  small. `beast.py` does the same for animals with four legs, described in `assets/animals.py`: its
  clips place the feet and find the angles of the joints. Both draw on `skin.py`. Who is who is in
  `assets/cast.json`, which the designer writes; a test compares it with `names.ts` and the manifest.
- Limbs are skins of their own that end inside each other, or `sever` would leave holes. When a clip's
  timing changes, so must `HEAVES`, `BARKS` and `BURSTS` in the engine's `gore.ts`; when a stride does,
  so must `STRIDES` (animals) or `GAITS` (people) in `figure.ts`, or feet slide. All gaits of people start
  with the same foot, as changing between them goes on from the same moment of the step (`inStep`).
- `cough.wav`, `retch.wav`, `squits.wav` and `burp.wav` are recordings, cut to match `BARKS`, `HEAVES` and
  `BURSTS`; `assets/SOUNDS.md` has their sources. `npm run assets:trailblazer` does not make them.
- The covered wagon is `assets/wagon.py`, made with `tools/blender/craft.py`: planks, turned wood, hoops, ropes
  and cloth that share one painted texture, with soft shadows and dust baked into the colours. Its size has to
  match `WAGON_PARTS` in `solid.ts`; a test compares them. `wagon-view.ts` puts the parts together: `gear`, with
  the yoke, stays with the oxen, while the bed tilts when a rear wheel comes off. The material `Paint` gets
  another colour for each `slot`. The yoke lies where the necks are in the clips of the ox.
- Illness only shows from `ILLNESS.shows` on: marker, complexion, symptoms and whether medicine helps.
- Shots hit what is drawn: `aim.ts` asks the models (`AnimatedModel.hit`) what is in the cross hairs, down to
  the bone, and sends that along as `target` and `wound`. `shoot` in `harm.ts` only checks that it can be true,
  so whoever fires without a `target` hits nobody. `RIFLE.damage` depends on the part (`zoneOf`). The last `wound`
  stays in the entity, for `gore.ts` to show it. A new bone has to be added to `PARTS` in `entities.ts`; a test checks that.
- `client/src/view`: `aim.ts` turns what is in the cross hairs into a direction for the rifle,
  `land-view.ts` builds ground and scenery from the rules' `groundHeight`, once per journey: at
  once for whoever enters a room, which takes half a second, and a few milliseconds per frame when another
  party gathers in Missouri after a journey.
  `pond-view.ts` lays finer ground with a shore over it at each water hole, and has the material of all water.
  Its light comes from `ripples.jpg`, which has numbers in each channel and no picture; `media.py` says which.
  The dead `FISH` of foul ones are made in `assets/lib/deadfish.py`.
  `grass-view.ts` plants grass only around the camera, one square per frame, in the colour of the ground there.
- Plants, rocks and mountains are made in `tools/blender/nature.py`, houses and forts in `assets/props.py`. Foliage is
  plain triangles with the normals of the whole crown, and light and dark painted into the colours: no
  transparent textures, which cost pixels. `SCENERY` in `land-view.ts` says how many of each a region has.
  `client/src/news.ts` finds out what to announce by comparing two worlds.

`games/tailgate` is Tailgate, a side-scroller for up to four players, against aliens. Each leads a crowd of people, on foot or in a
pickup truck. It is over when the last of all crowds is dead.
There is also a chase, which is switched off for now (`CHASE_ON` in `tuning.ts`): in a part of the road (`CHASE`) the camera
swings behind the truck, which can be steered there. `chase.test.ts` tests it with the switch on. Whoever turns it on
also has to add steering to the help in `index.html` and to the README.

- `rules`: x runs along the road, y is up, z to the right of it. Seen from the side, everybody can go across
  the road, and a truck steers to its `lane` by itself. z does not count for the bullets of people there, but for bolts, bites, blasts and being run over. `truck.ts` drives (springs, ramps, dents). `people.ts` is what the NPCs do: run
  along, hop on, fall off, aim roughly where the player points, get sick. `shots.ts` has bullets, rockets and bolts, `aliens.ts` greys and saucers,
  whose `beam` bursts the head of its `prey` unless hits on the saucer break it off,
  `stage.ts` the waves and the parked trucks. Numbers are in `tuning.ts`; the shape of the truck there has to match `assets/truck.py`, and a test compares them.
- A player's own entity is the `crowd` (`crowd.ts`): the place where its people should be, or that of their truck. Each `person` is an
  entity with an `owner`, and so is each `truck`, whose `owner` is 0 while it is parked. All three are predicted (`isPredicted`), so
  the view must not take an id for the same thing in the next frame without looking at its `kind`. Whoever has nobody left gets
  somebody from a friend, and people whose player has left join others.
- People wait in the trailers of `HIDEOUTS` (`hideouts.ts`), which the view also builds there, until a crowd stops in front. The dead stay dead.
- `npm run balance -w @game/tailgate -- <games> <minutes>` lets a computer play (15 seconds for 8 games) and prints how long it lasted, who
  died of what, and how much of it was in a truck. Run it after changing numbers in `tuning.ts`.
- `land.ts` is the country. `chaseAt(x)` says how much of a chase there is, and everything depends on it: steering, the camera,
  and by `isFlat` whether z counts. As it only needs the x of a truck, players can be in different parts at once. The road
  bends (`roadAt`), but always goes on along x; whatever is beside it has an `offset`, square to the road, for
  `heightBeside` and `atOffset`. It has to be straight, at z = 0, wherever `chaseAt` is below 1; a test checks that.
- `CLIFF` is a part of the chase with rock on the left and a canyon on the right. Everybody in a truck that
  `isOver` the edge dies. In a chase aliens come from ahead (`AHEAD`).
- Seen from the side, A and D drive, and W and S lead across the road. Seen from behind, it is the other way round; `sideways.ts` lets a key that is
  held while the camera swings keep its meaning.
- The input has the point that the mouse is at, relative to the crowd, so a late one still fits. The view
  finds it (`#aimAt`), and moves it to an alien that is close to the mouse on the screen.
- Bullets are never sent: the view sees a `cooldown` jump up, and asks the rules (`reachOf`) how far one went.
- Everybody brings a gun, as different from those of the others as possible (`recruit`). A new one needs an entry in `WEAPONS`, a name in
  `entities.ts`, a model and a sound of that name, and its `MUZZLES` and `CLIPS` in `figures.ts`.
- People are caricatures with the redneck traits of `human.py` (mullet, plaid, camouflage, trucker hat, overalls), which any
  game can use; `Human.countrified` makes one of anybody. Who is who is in `assets/cast.json`; a test compares it with
  `names.ts`. Greys have the same skeleton, so all clips fit them, and they can lose the same limbs.
- `assets/gore.py` makes the innards twice with `tools/blender/innards.py`: red ones, and green ones for aliens. After a
  change there, make them for both games. The engine picks any of those that only differ in a number (`chunk_2`).

`.github/workflows/pages.yml` publishes what `arcade/build.ts` makes, the landing page and all games, to GitHub Pages, with a
relative base: refer to files through `import.meta.env.BASE_URL`. No server of ours is involved: `VITE_PEERJS_URL` makes the games
p2p only, introduced by the public PeerJS server. Each has a name of its own there (`peerjs` in its `main.ts`), which
keeps its rooms apart. To try that with any game, which needs the internet:
`VITE_PEERJS_URL='wss://0.peerjs.com/peerjs?key=peerjs' npm run test:e2e -w @game/trailblazer -- -g p2p`.

A new game is a new folder in `games` with the same parts: a `Game` and its `HostedGame`, a
`main.ts` that calls `startServer`, and a client that calls `joinRoom`. The root scripts name
each game: add it to `typecheck`, `build` and `test:e2e`, and to `arcade` with a poster, with the same ports as the others in
`playwright.config.ts`.

`NetHost` is the central idea: the same class is the authority in the Node process
(client-server) and in the first player's browser (p2p, star topology over WebRTC).

When a p2p host goes away, guests reconnect as after any lost connection. The signaling server lets
one of them host, and it continues from the last snapshot and player list it received (`Handover`).
State that lives outside the entities, such as a score kept in `room.ts`, would be lost: put it in
an entity.

To feel a bad network, add `&lag=80&jitter=30&loss=5` (ms, ms, percent) to a room link. The HUD
shows round trip, loss and prediction corrections, and the frame rate and resolution.

Laptops that get hot slow their CPU down after a few minutes, and then everything seems slow at once
(`pmset -g therm` on a Mac shows the limit). Drawing fewer frames keeps them cool, so Trailblazer goes down
to 30 per second for good when the processor has slowed down or after ten slow seconds
(`Screen.limitWhenSlow`), and says why in the console. `Throttling` times a small calculation for this, which only counts
while frames keep the processor busy: fast ones also slow down to save power. `&fps=30` in a room link does so
from the start, and `&fps=60` never. `&measure` shows on the screen where the time goes (`Meter`), without any limit.

## Rules

- Whatever a second game could use goes in `packages`, the rest in the game's own folder.
- Game logic goes in the game's `rules`. `step` must be pure, and random only through
  `Draft.random`: clients run it again to correct predictions. Only `join`, which runs once and on
  the host, may use `Math.random`, as Trailblazer does for its first country. World states are immutable once created.
- `step` must not depend on the order of the entities: hosts and clients store them differently. Sort
  first when the order matters, as the derby does before it resolves crashes.
- The rules never announce events: `view/game-view.ts` finds out what happened by comparing entities
  with the frame before, and plays sounds and effects for it.
- Drawing pixels is what costs time, not JavaScript: a Retina screen has four times as many, which is
  why Trailblazer gives `Screen` a `maxRatio`. Measure
  rendering changes in a big fight at `deviceScaleFactor: 2`, and keep materials matte (`makeMatte`).
- Whatever first shows up during a game has to be in what the view's `rehearse` returns, or its shaders
  are compiled, and the game stutters, at that moment. `Screen.warmUp` draws it once while loading.
  The same goes for slow preparations, such as fitting the clips to a person (`createEverybody`).
  Copies of a material lose an `onBeforeCompile` that was set on it, and what draws nothing yet does not count:
  `Gore.rehearse` has a victim of its own for that. No `linkProgram` should happen once a game has started.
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
- p2p over PeerJS has no TURN, so players behind strict NATs cannot connect. A host that hangs is replaced only
  once that server forgets it, after about a minute.
- p2p over PeerJS: that server does not know who was in a room. Who enters after the host is gone, or lost its
  connection to the server, and before a guest took over or the host is back, starts a new game there.
- p2p on a local network relies on mDNS. If peers stay on "Connecting…", check that the OS lets
  the browser access the local network. The e2e tests turn mDNS off.
- The loader has no Draco or KTX2 support; models may use meshopt compression.
- Derby: other players' cars are guessed to keep doing what they do, so with a slow connection a crash
  can look different for a moment before it is corrected. Debris lands differently for everybody.
- Trailblazer: houses, trees and rocks are not solid, also for bullets. Wagons can drive through
  each other. Only the own player is predicted.
- Every client gets the whole world (no interest management), and the host does not rewind for
  shots (no lag compensation).
