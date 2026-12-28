# cl-peer2

Experiments with 3D multiplayer games in the browser, over client-server and peer-to-peer
networking. `packages` holds the reusable
engine and networking, `games` the games. So far there is one: **Monsters vs. Mob**, a co-op
beat-'em-up for one to four players.

```bash
nvm install
npm install
npm run dev
```

Open http://localhost:5173 in two windows, side by side, and pick the same mode and room in both.

| Key          | Action                                                                      |
| ------------ | --------------------------------------------------------------------------- |
| WASD, arrows | Walk                                                                        |
| J (or Z)     | Punch: three in a row end in a smash. Swing a weapon. Throw a held villager |
| K (or X)     | Pick up a weapon, or grab a villager. With full hands: throw                |
| Space (or L) | Jump; J in the air slams the ground                                         |
| Enter        | Chat                                                                        |

Gamepads work too.

See [AGENTS.md](AGENTS.md) for the layout, commands, conventions and known limits.
