# cl-peer2

Experiments with 3D multiplayer games in the browser, over client-server and peer-to-peer
networking. `packages` holds the reusable engine and networking, `games` the games:

- **Monsters vs. Mob**, a co-op beat-'em-up for one to four players: `npm run dev`
- **Last Car Rolling**, a demolition derby for one to eight: `npm run dev:derby`
- **Trailblazer**, a co-op trek along the Oregon Trail for one to six: `npm run dev:trailblazer`
- **Tailgate**, armed cousins and their pickup trucks against aliens, for one to four (a prototype): `npm run dev:tailgate`

```bash
nvm install
npm install
npm start
```

Open http://localhost:5170 and pick a game. To play with somebody, or with yourself in two windows side by side, pick the
same mode and room in both. The commands above run a single game on http://localhost:5173 instead, and show changes to
its code at once.

## Monsters vs. Mob

| Key          | Action                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------ |
| WASD, arrows | Walk                                                                                                               |
| J (or Z)     | Punch: three in a row end in a smash. Swing a weapon. With a villager in hand: rip off a limb, which is a weapon   |
| K (or X)     | Pick up a weapon, or grab a villager. With full hands: throw. A pitchfork is a spear, and stays in whoever it hits |
| Space (or L) | Jump; J in the air slams the ground. With a villager in hand: rip it apart                                         |
| Enter        | Chat                                                                                                               |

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

## Trailblazer

Lead 24 pioneers and their three wagons to Oregon. The score is how many get there.

| Key                | Action                                                                |
| ------------------ | --------------------------------------------------------------------- |
| WASD, Shift, Space | Walk, run, jump                                                       |
| Mouse (or arrows)  | Look around; click into the picture first                             |
| Right, left button | Aim, shoot (or K, J)                                                  |
| R, V               | Reload; hit with the rifle butt, which stuns without killing          |
| F                  | Plant a flag. The wagons go from flag to flag                         |
| X                  | Remove one flag: next to you, in the cross hairs, or else the last    |
| H                  | Take all flags away: the wagons halt, and make camp                   |
| E (hold)           | Pull out of the river, cure, feed, butcher, store, repair, taste, ... |
| Enter              | Chat                                                                  |

- Hunt, butcher and carry the meat to a wagon. Halt at good water; taste a pond before others do.
- Wagons need a ford, where the river is pale. Rough ground breaks wheels.
- Camp at night: the fire keeps wolves away, and people warm in the mountains. The sick recover.
- Starving people turn on each other. Give them meat, or knock them out before they kill somebody.
- The ill cough, throw up and have to squat. Some of it spreads. Cure them, or let them rest at a camp. Not for the squeamish.

Gamepads work too.

## Tailgate

They landed in the wrong county. You lead a bunch of armed cousins, on foot or in a pickup truck, who shoot at what you point
at. The dead stay dead, and when the last one is gone, so is the county.

| Key          | Action                                        |
| ------------ | --------------------------------------------- |
| A, D         | Run or drive; in a truck the other one brakes |
| W, S         | Across the road, away from you and back       |
| Mouse        | Where they aim. They get there when they can  |
| Click, Space | Open fire                                     |
| E            | Everybody into the truck, or out of it        |
| M            | Sound off and on                              |
| Enter        | Chat                                          |

- Where a bed sheet says HELP, somebody is hiding. Stop in front of the trailer until they are out: up to ten can follow you.
- A truck is fast, and flattens the grey ones, but it does not last. Whoever crawls out of the wreck runs until there is another.
- Bolts can be sidestepped, and a truck only flattens what it hits: steer for them. It has to roll to change lanes.
- Do not jump off at full speed, and do not expect those on the hood to stay there.
- When a saucer turns violet, a thin line shows whose head it is after. Then comes the beam, and the head bursts in under a second. Hit the saucer to break it off, or get into the cab.
- Rough roads can make people sick, and it is catching. The sick do not shoot.
- With friends, everybody leads their own bunch. Whoever has nobody left gets somebody from a friend.

## On GitHub Pages

Every push to `main` builds the landing page and all games, and publishes them (`.github/workflows/pages.yml`). To set it up, choose
GitHub Actions as the source in the repository's settings, under Pages.

There is no server to run: the games are peer-to-peer only there, and players find each other over the
[public server of PeerJS](https://peerjs.com), and through their routers with a public STUN server of Google. Both are
free, shared by everybody and come without guarantees. They see the names of rooms and the addresses of players, but
not the game. Anybody who enters the same room name in the same game plays along. Some players will not be able to connect to
each other, such as those behind strict company or mobile networks: that takes a TURN server, which nobody offers for free.

## Character designer

`npm run design` opens a designer for the people of Trailblazer and Tailgate on http://localhost:5180: pick somebody,
move the sliders or roll the dice, watch them in any of the game's animations, and save. It needs
[Blender](https://www.blender.org) 4.2 or newer. Other games can use it as well.

See [AGENTS.md](AGENTS.md) for the layout, commands, conventions and known limits.
