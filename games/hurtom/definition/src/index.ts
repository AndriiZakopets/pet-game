/**
 * Hurtom's definition (ADR-0007 → `games/<id>/definition`, the contract's `GameDefinition`): the
 * core's simulation and level flow handed to the `sync-realtime` kit, with the core's snapshot
 * codec as the kit's delta codec and as the room snapshot. Shell glue only: every function it
 * names is the core's and pure. Imported by the realtime room server, the bots and the game's
 * client, never by the lobby (that reads the manifest).
 *
 * The level flow (core README → Level flow; #73's handoff on #74):
 * - **Start:** `initialState()` is the first level of the sequence with no seat taken; the kit seats
 *   the players (`addPlayer`, the core's `seatTaken`) before the first tick, so they start together
 *   on their spawn points.
 * - **Seat hold:** `removePlayer` (`seatVacated`) runs only when the hold runs out or the player
 *   leaves; a player who dropped keeps the seat, and so the character, until then.
 * - **Finished level:** once every seated body is in the exit zone `step` only counts ticks,
 *   `isSafePoint` is true and `levelResult(state)` is the round's summary, which the client shows
 *   as the results. A player seated after the finish has a seat but no body until the restart.
 * - **Restart:** the host's `restart` (#301) is `startLevel(levelOf(state), state)`: the same level
 *   from its spawn points with the same seats, the tick going on, at any time in the game. The kit
 *   applies it between two ticks, so the next snapshot carries it to every client.
 */
import type { GameDefinition, SnapshotCodec } from "@pet-game/game-contract";
import {
  type HurtomState,
  INPUT_MASK,
  type Level,
  SIM_VERSION,
  TICK_HZ,
  decodeSnapshot,
  encodeKeyframe,
  encodeSnapshot,
  hashState,
  initState,
  isSafePoint,
  levelById,
  migrateSnapshot,
  seatTaken,
  seatVacated,
  startLevel,
  step,
} from "@pet-game/hurtom-core";
import { hurtom } from "@pet-game/hurtom-manifest";
import type { DeltaCodec, RealtimeGame } from "@pet-game/sync-realtime";

/**
 * The level a room plays: the MVP demo level (#263, design.md → Demo level). The MVP's sequence is
 * this one level; another level for every room changes only this constant.
 */
export const LEVEL_ID = "demo";

/** A netcode snapshot every second tick: 128 Hz at the 256 Hz tick (owner, 2026-12-13, #69). */
export const SNAPSHOT_EVERY = 2;

/** The level a state is on. Every state the game makes or decodes is on a level this build knows. */
export function levelOf(state: HurtomState): Level {
  const level = levelById(state.levelId);
  if (level === undefined) throw new RangeError(`hurtom: unknown level ${state.levelId}`);
  return level;
}

/**
 * A decoded state this build can play: its level is one it knows, with as many objects, and it has
 * no more seats than the level has spawn points. Anything else is refused as not a state, so a
 * room snapshot or a peer from another build never reaches `step` with a level it cannot load.
 */
function playable(state: HurtomState): HurtomState | null {
  const level = levelById(state.levelId);
  if (level === undefined) return null;
  return state.objects.length === level.objects.length && state.seats.length <= level.spawns.length ? state : null;
}

/** The keyframe as the kit's and the contract's state codec: `null` for anything but a playable keyframe. */
export function decodeState(bytes: Uint8Array): HurtomState | null {
  const result = decodeSnapshot(bytes);
  return result.ok ? playable(result.value) : null;
}

/**
 * The core's snapshot codec as the kit's delta codec (#69): a delta against the snapshot the client
 * acknowledged, or a keyframe when the level, the seats or the objects count changed
 * (`encodeSnapshot` picks), which `decode` reads too.
 */
export const hurtomDelta: DeltaCodec<HurtomState> = {
  encode: (base, state) => encodeSnapshot(state, base),
  decode: (base, bytes) => {
    const result = decodeSnapshot(bytes, base);
    return result.ok ? playable(result.value) : null;
  },
};

/** Hurtom on `levelId` for the kit (tests play other levels too). */
export function createHurtomGame(levelId: string = LEVEL_ID): RealtimeGame<HurtomState> {
  const level = levelById(levelId);
  if (level === undefined) throw new RangeError(`hurtom: unknown level ${levelId}`);
  return {
    tickHz: TICK_HZ,
    simVersion: SIM_VERSION,
    maxPlayers: hurtom.players.max,
    inputMask: INPUT_MASK,
    snapshotEvery: SNAPSHOT_EVERY,
    delta: hurtomDelta,
    initialState: () => initState(level, 0),
    addPlayer: (state, seat) => seatTaken(levelOf(state), state, seat),
    removePlayer: seatVacated,
    step: (state, inputs) => step(levelOf(state), state, inputs),
    encodeState: encodeKeyframe,
    decodeState,
    hashState,
    isSafePoint: (state) => isSafePoint(state),
    // The host's restart (#301; design.md → Falling out, respawn and restart): the state's own
    // level from its spawn points with the same seats, the tick going on. A seat taken after the
    // level finished gets its body here.
    restart: (state) => startLevel(levelOf(state), state),
  };
}

export const hurtomGame: RealtimeGame<HurtomState> = createHurtomGame();

/**
 * The room snapshot (live-compatibility.md rule 6): the keyframe of snapshot codec version
 * `SNAPSHOT_CODEC_VERSION`, whose layout is frozen from this release on (core README → Wire codecs).
 */
export const hurtomSnapshot: SnapshotCodec<HurtomState> = {
  encode: encodeKeyframe,
  decode: decodeState,
  migrate: migrateSnapshot,
};

/** What the realtime room server's registry lists (`apps/room-server-realtime/src/games.ts`). */
export const hurtomDefinition: GameDefinition<HurtomState, RealtimeGame<HurtomState>> = {
  manifest: hurtom,
  sync: hurtomGame,
  snapshot: hurtomSnapshot,
};
