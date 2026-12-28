# @peer/net

Real-time state sync for games. One side, the _host_, is the authority; clients send inputs and
get the world back. It works over anything that implements `Transport` and does no I/O itself.

## Using it

1. Describe the game as a `Game`: codecs for inputs, entities and messages, plus a pure `step`.
2. The authority creates a `NetHost`, passes each connection to `accept`, and calls `update()`
   often.
3. Each player creates a `NetClient` with a function that opens a connection, sets `input`, calls
   `update()` often, and draws `view()` every frame.

`games/monsters/rules/game.ts` is a complete example.

## Datatypes

TypeScript types follow from the codecs: `type Player = Infer<typeof player>`.

| Codec                             | Holds                                             | Bits                  |
| --------------------------------- | ------------------------------------------------- | --------------------- |
| `bool`                            | true or false                                     | 1                     |
| `uint(n)`, `int(n)`               | whole numbers of a known size, up to 32 bits      | n                     |
| `varuint`, `varint`               | whole numbers, usually small: ids, counts, scores | 8 per 7 bits of value |
| `uint64`                          | bigint: database ids                              | 64                    |
| `oneOf('a', 'b')`                 | one of a fixed list of strings                    | just enough           |
| `quantized({ min, max, step })`   | numbers in a known range                          | log2(range / step)    |
| `float16`, `float32`, `float64`   | numbers of unknown size                           | 16, 32, 64            |
| `angle(n)`                        | radians, wraps around                             | n                     |
| `vec2(axis)`, `vec3(axis)`        | `{ x, y }`, `{ x, y, z }` of any number codec     | 2 or 3 axes           |
| `direction(n)`                    | 3D vector of length 1                             | 2n                    |
| `rotation(n)`                     | quaternion                                        | 2 + 3n                |
| `string(maxBytes)`, `bytes(max)`  | UTF-8 text, raw data                              | length + data         |
| `nullable(c)`                     | a value or null                                   | 1 + value             |
| `struct({ ... })`                 | object with fixed fields                          | sum of fields         |
| `union('kind', { ... })`          | one of several structs                            | tag + struct          |
| `array(c, max)`, `map(k, v, max)` | lists and maps                                    | length + items        |
| `series(c, max)`                  | list whose neighbours are alike: paths, samples   | length + deltas       |

Need something else? `createCodec` takes `write` and `read`. Add it to the table in
`codec.test.ts`, which checks the rules that the rest relies on.

## Choosing precision

| Value                     | Suggestion                                          | Largest error       |
| ------------------------- | --------------------------------------------------- | ------------------- |
| Position in a 100 m level | `quantized` with step 0.01: 14 bits per axis        | 5 mm                |
| Position in an open world | `float32`, but 10 km out its steps are already 1 mm | grows with distance |
| Heading                   | `angle(8)`, `angle(10)`                             | 0.7°, 0.18°         |
| Aim, surface normal       | `direction(8)`, `direction(12)`                     | 1°, 0.06°           |
| Rotation                  | `rotation(9)`: 29 bits instead of 128               | 0.5°                |
| Speed, health, charge     | `quantized` with the coarsest step nobody notices   | half a step         |

- **Prefer `quantized` to floats.** Its error is the same everywhere, it clamps instead of
  overflowing, zero is exact, and small changes cost about half the bits.
- **Precision costs less than it seems.** Snapshots carry only changed fields, so an extra bit
  is paid for only while that value moves.
- **Rounding is part of the simulation.** The host rounds every entity after every tick, and
  clients do the same, so that predictions match bit for bit. Two consequences:
  - A change smaller than half a step per tick is lost. Something moving 0.05 units per second at
    30 ticks per second needs a step below 0.003.
  - Values that decay (`speed * 0.9`) stop short of zero. Snap them once they are close.
- **Clients only see what is in the entity.** Hidden state that affects `step`, such as a
  cooldown, must be a field, or predictions will be wrong.

## How it works

- **Ticks.** Host and clients run the same fixed-rate `step`. Clients run slightly ahead, so that
  inputs arrive about two ticks before they are needed. The host reports how early they were, and
  the client's clock speeds up or slows down by up to 5% to stay there.
- **Inputs** go out every tick, unreliably, each packet repeating the last 8. Missing ones are
  assumed to equal the one before.
- **Snapshots** are deltas from the last one that the client confirmed, so a lost one is never
  sent again; the next one covers it. Clients that cannot keep up get fewer.
- **Prediction.** `view()` shows your own entity from the local simulation. When the host
  disagrees, the client starts again from the host's state, repeats its inputs since, and blends
  over 150 ms. Return true from `isPredicted` for other things that must react at once.
- **Interpolation.** Everything else is drawn between two snapshots that have both arrived:
  about two snapshots in the past, more if they arrive irregularly.
- **Messages** (`send`, `broadcast`) are reliable and ordered. Use them for events, not state.
  They are dropped while disconnected.
- **Reconnecting** is automatic. The player stays in the world for 10 s and resumes with a secret
  token. Connections count as lost after 5 s of silence.
- **Host migration** (p2p, with `migratable: true`). Clients also get the player list, with hashes
  in place of the secret tokens. When reconnecting, `connect` receives this as a `Handover`; if
  the host is gone, it can start a new `NetHost` from it with `resume`. Everybody stays the same
  player. Which client takes over is up to the caller; here the signaling server decides.
- **Safety.** Host and clients compare a hash of all codecs first. Malformed packets, floods and
  oversized packets end that connection only. NaN and Infinity cannot be received.

## Trade-offs to tune

| Setting                 | Higher means                                           |
| ----------------------- | ------------------------------------------------------ |
| `tickRate`              | faster response; more CPU and more inputs to send      |
| `snapshotInterval`      | less bandwidth; others are shown further in the past   |
| `timeoutMs`, `resumeMs` | more patience with bad connections; ghosts stay longer |

Over WebSocket, one lost packet holds up everything behind it. WebRTC avoids that, so expect p2p
to look smoother than client-server on a lossy network.

Not included: interest management (every client gets every entity) and lag
compensation (rewinding the world to judge shots).

## Testing

`session.test.ts` runs a host and clients on a virtual clock with simulated latency, jitter, loss
and duplicates: minutes of play in about a second, identical every time. `withConditions` does
the same to a live connection.
