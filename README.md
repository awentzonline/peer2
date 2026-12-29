# cl-peer2

Experiments with 3D multiplayer games in the browser, over client-server and peer-to-peer
networking. `packages` holds the reusable engine and networking, `games` the games:

- **Monsters vs. Mob**, a co-op beat-'em-up for one to four players: `npm run dev`
- **Last Car Rolling**, a demolition derby for one to eight: `npm run dev:derby`

```bash
nvm install
npm install
npm run dev
```

Open http://localhost:5173 in two windows, side by side, and pick the same mode and room in both.

## Monsters vs. Mob

| Key          | Action                                                                      |
| ------------ | --------------------------------------------------------------------------- |
| WASD, arrows | Walk                                                                        |
| J (or Z)     | Punch: three in a row end in a smash. Swing a weapon. Throw a held villager |
| K (or X)     | Pick up a weapon, or grab a villager. With full hands: throw                |
| Space (or L) | Jump; J in the air slams the ground                                         |
| Enter        | Chat                                                                        |

## Last Car Rolling

| Key          | Action                                          |
| ------------ | ----------------------------------------------- |
| WASD, arrows | Drive, brake, reverse                           |
| Space        | Handbrake, to throw the tail around             |
| C            | Switch between the chase view and driver's seat |
| Q            | Look the other way                              |
| H            | Horn                                            |
| Enter        | Chat                                            |

Keep reversing and the camera turns to the rear by itself.

Protect your engine: it sits in front, so ram with the rear. Hits to the side and rear cost the
other car more than you. Corners lose their wheels, and a smoking engine soon burns.

Gamepads work too.

See [AGENTS.md](AGENTS.md) for the layout, commands, conventions and known limits.
