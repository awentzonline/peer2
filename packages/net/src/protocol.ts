import { BitReader, BitWriter, DecodeError } from './bits.ts';
import {
  array,
  bool,
  bytes,
  type Codec,
  type Infer,
  int,
  oneOf,
  series,
  string,
  struct,
  uint,
  union,
  varuint,
} from './codec.ts';
import type { Entities, EntityId, Game } from './game.ts';

/** Raise this when the packets below change. */
const PROTOCOL_VERSION = 2;

/** Each input packet repeats this many recent inputs, so that losing a few costs nothing. */
export const INPUT_REDUNDANCY = 8;
/** How many ticks old a snapshot may be and still serve as the base of a delta. */
export const MAX_BASE_AGE = 64;
/** Upper bound of the lead that the host reports. */
export const MAX_LEAD = 127;

/*
 * Every packet starts with one bit: reliable or not. The unreliable kinds are sent all the
 * time, so there is only one per direction: `input` to the host, `snapshot` to the client.
 */

const snapshotHeader = struct({
  tick: varuint,
  /** The snapshot this one is a delta of, as an age in ticks. 0: not a delta. */
  baseAge: varuint,
  /** The newest input packet received, and how long ago: gives the round-trip time. */
  inputSeq: varuint,
  inputAgeMs: varuint,
  /** How many ticks early that input was. The client adjusts its clock with it. */
  inputLead: int(8),
});
export type SnapshotHeader = Infer<typeof snapshotHeader>;

export type Protocol<I, E, C, H> = ReturnType<typeof createProtocol<I, E, C, H>>;

/** Who is playing, for a client that may have to take over as the host. */
const roster = struct({
  players: array(
    struct({
      id: varuint,
      /** Recognizes a returning player, without letting others pose as that player. */
      tokenHash: bytes(32),
    }),
    1023,
  ),
  nextPlayerId: varuint,
  /** The player in the same process as the host. 0: none. */
  hostPlayerId: varuint,
});
export type Roster = Infer<typeof roster>;

/** Everything a new host needs to continue a game. See `NetClient` and `HostOptions.resume`. */
export interface Handover<E> extends Roster {
  tick: number;
  entities: Entities<E>;
}

export function createProtocol<I, E, C, H>(game: Game<I, E, C, H>) {
  const inputPacket = struct({
    seq: varuint,
    /** The newest snapshot received; the host may use it as a base. 0: none. */
    ackTick: varuint,
    /** The tick that the last of `inputs` is for; the others are for the ticks before it. */
    tick: varuint,
    inputs: series(game.input, INPUT_REDUNDANCY),
  });

  // Keep `hello` and `rejected` unchanged and first, so that versions can refuse each other.
  const toHost = union('t', {
    hello: struct({ version: uint(32), token: string(64) }),
    message: struct({ body: game.clientMessage }),
  });
  const toClient = union('t', {
    rejected: struct({ reason: string(200) }),
    welcome: struct({ playerId: varuint, token: string(64), tick: varuint }),
    message: struct({ body: game.hostMessage }),
    roster,
  });

  const version = hash(
    [
      PROTOCOL_VERSION,
      game.tickRate,
      game.snapshotInterval,
      game.input.signature,
      game.entity.signature,
      game.clientMessage.signature,
      game.hostMessage.signature,
    ].join('|'),
  );

  return {
    version,
    toHost: withUnreliable(toHost, inputPacket),
    toClient: {
      ...withUnreliable(toClient, snapshotHeader),
      /** Encodes a snapshot. `body` is shared by all clients that have the same base. */
      encodeSnapshot(header: SnapshotHeader, body: Uint8Array): Uint8Array<ArrayBuffer> {
        const writer = new BitWriter();
        writer.bool(false);
        snapshotHeader.write(writer, header);
        writer.bytes(body);
        return writer.finish();
      },
    },
    encodeEntities(base: Entities<E> | undefined, entities: Entities<E>): Uint8Array {
      const writer = new BitWriter();
      writeEntities(writer, game.entity, base ?? new Map(), entities);
      return writer.finish();
    },
    readEntities: (reader: BitReader, base: Entities<E> | undefined): Entities<E> => {
      reader.bytes(0); // skips to the byte boundary where the body starts
      const entities = readEntities(reader, game.entity, base ?? new Map());
      reader.end();
      return entities;
    },
  };
}

function withUnreliable<R, U>(reliable: Codec<R>, unreliable: Codec<U>) {
  return {
    encodeReliable: (packet: R) => encodeTagged(true, reliable, packet),
    encodeUnreliable: (packet: U) => encodeTagged(false, unreliable, packet),
    /** Throws DecodeError. An unreliable packet may have more data left in `reader`. */
    decode(bytes: Uint8Array) {
      const reader = new BitReader(bytes);
      if (!reader.bool()) return { unreliable: unreliable.read(reader), reader };
      const packet = reliable.read(reader);
      reader.end();
      return { reliable: packet };
    },
  };
}

function encodeTagged<T>(tag: boolean, codec: Codec<T>, packet: T): Uint8Array<ArrayBuffer> {
  const writer = new BitWriter();
  bool.write(writer, tag);
  codec.write(writer, packet);
  return writer.finish();
}

// ---- Entities ----

const change = oneOf('added', 'updated', 'removed');

/** Lists only the entities that differ from `base`, in order of id. */
function writeEntities<E>(
  writer: BitWriter,
  codec: Codec<E>,
  base: Entities<E>,
  entities: Entities<E>,
): void {
  const changed: EntityId[] = [];
  for (const [id, entity] of entities) {
    const old = base.get(id);
    if (old === undefined || !codec.equals(old, entity)) changed.push(id);
  }
  for (const id of base.keys()) if (!entities.has(id)) changed.push(id);
  changed.sort((a, b) => a - b);

  writer.varuint(changed.length);
  let previous = 0;
  for (const id of changed) {
    writer.varuint(id - previous);
    previous = id;
    const old = base.get(id);
    const entity = entities.get(id);
    if (entity === undefined) {
      change.write(writer, 'removed');
    } else if (old === undefined) {
      change.write(writer, 'added');
      codec.write(writer, entity);
    } else {
      change.write(writer, 'updated');
      codec.writeDelta(writer, old, entity);
    }
  }
}

function readEntities<E>(reader: BitReader, codec: Codec<E>, base: Entities<E>): Entities<E> {
  const entities = new Map(base);
  let id = 0;
  for (let remaining = reader.varuint(); remaining > 0; remaining--) {
    id += reader.varuint();
    const kind = change.read(reader);
    if (kind === 'added') {
      entities.set(id, codec.read(reader));
      continue;
    }
    const old = entities.get(id);
    if (old === undefined) throw new DecodeError('change to an unknown entity');
    if (kind === 'removed') entities.delete(id);
    else entities.set(id, codec.readDelta(reader, old));
  }
  return entities;
}

/** FNV-1a, 32 bits. Detects mistakes, not attacks. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  }
  return value >>> 0;
}
