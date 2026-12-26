/**
 * The `sync-realtime` server shell (ADR-0005; ADR-0017 → Sync kits): one room's fixed-tick loop on
 * timers, never a busy wait (engineering.md → Performance budgets: shared-core VMs throttle it).
 * Rules live in `../core`; this file owns the clock, decodes the game channel and sends
 * snapshots: to each game channel 2 connection a delta against its acknowledged snapshot when the
 * game has a delta codec and the server still holds that snapshot (`core/delta.ts`), else a
 * keyframe. The room server decides who is seated and how bytes reach each client.
 *
 * Cost per room: the last `DELTA_HISTORY` (64) states, shared by all connections (references to
 * states the loop made anyway), and per connection two numbers. Per snapshot, one keyframe encode
 * and one delta encode per distinct base among the connections: at most the smaller of the number
 * of connections (spectators included) and `DELTA_HISTORY`.
 */
import {
  type RealtimeConfig,
  type RealtimeGame,
  type ServerRoom,
  type SnapshotHistory,
  acknowledge,
  advance,
  chooseBase,
  createServerRoom,
  decodeGameMessage,
  encodeGameMessage,
  GAME_CHANNEL_VERSION,
  MIN_GAME_CHANNEL_VERSION,
  msToTicks,
  receiveInputs,
  remember,
  restartServerRoom,
  resumeServerRoom,
  setSeats,
  type SnapshotMessage,
  snapshotOf,
} from "@pet-game/sync-realtime";

/** Game messages larger than this are dropped unread. */
export const MAX_CLIENT_MESSAGE_BYTES = 128;

/** Why a client's game message was dropped; the caller logs it (security-privacy.md → Server authority 2). */
export type DroppedMessage = "too-large" | "invalid";
/** A late loop catches up at most this many ticks at once; further behind, it skips ahead. */
const MAX_CATCH_UP_TICKS = 64;

/** One client connection of the room, as the room server knows it. */
export interface GameConnection {
  /** Unique per connection: a reconnect is a new connection, with no acknowledgement yet. */
  readonly id: number;
  /** The game channel version: the room protocol version the connection negotiated. */
  readonly version: number;
}

export interface RealtimeRoomOptions<S> {
  readonly game: RealtimeGame<S>;
  readonly config: RealtimeConfig;
  /**
   * Sends a netcode snapshot to every client of the room: `encode` gives the bytes for one
   * connection (in its game channel version), or `null` to send it nothing.
   */
  readonly sendEach: (encode: (to: GameConnection) => Uint8Array | null) => void;
  /** A monotonic clock in milliseconds (`performance.now`). */
  readonly now?: () => number;
  /** Told when the loop fell behind and skipped ticks. */
  readonly onSkip?: (ticks: number) => void;
  /** Told how long each tick took to simulate and send (ms, on `now`): the metrics line's tick p99. */
  readonly onTick?: (ms: number) => void;
  /**
   * A game moved here from another process at a safe point (ADR-0017 → Safe points and migration):
   * the loop goes on from this tick, state and seats instead of the game's initial state.
   */
  readonly resume?: { readonly tick: number; readonly state: S; readonly seats: readonly number[] };
}

export interface RealtimeRoom<S> {
  /** The seated players (GLOSSARY → seat); others watch. */
  setSeats(seats: readonly number[]): void;
  /**
   * One game message from a client, decoded in its connection's game channel version. `seat` is
   * the sender's seat, or `null` for a spectator, whose inputs are ignored but whose
   * acknowledgements count; `reply` answers the sender on the channel the message came on.
   * Returns why the message was dropped, or `null` when it was taken.
   */
  receive(
    from: GameConnection,
    seat: number | null,
    bytes: Uint8Array,
    reply: (bytes: Uint8Array) => void,
  ): DroppedMessage | null;
  /** The latest snapshot tick a connection acknowledged; `null` before its first (a keyframe is due). */
  acknowledged(connection: number): number | null;
  /** A connection closed: its acknowledgement and first snapshot are forgotten. */
  disconnect(connection: number): void;
  /** The last simulated tick and its state. */
  current(): ServerRoom<S>;
  /**
   * Stops the loop at the next tick that is a safe point and resolves with that tick and state
   * (a release moves the room then). Inputs keep arriving but no tick runs until `thaw` or `stop`.
   * Resolves with `null` when the room stops first.
   */
  freezeAtSafePoint(): Promise<ServerRoom<S> | null>;
  /** Runs a frozen loop again from its tick (the move failed); ticks before now are not replayed. */
  thaw(): void;
  /**
   * The host's restart (#301), between two ticks: every snapshot from the next tick on carries it.
   * `false`, with the room unchanged, when the game has no restart or the loop has stopped or is
   * frozen (its snapshot already went to a move: a restart now would not move with the room).
   */
  restart(): boolean;
  stop(): void;
}

export function startRealtimeRoom<S>(options: RealtimeRoomOptions<S>): RealtimeRoom<S> {
  const { game, config, sendEach } = options;
  const now = options.now ?? (() => performance.now());
  const tickMs = 1_000 / game.tickHz;
  const idleTicks = msToTicks(config.idleAfterMs, game.tickHz);
  const maxAheadTicks = msToTicks(config.maxAheadMs, game.tickHz);
  const resume = options.resume;
  let room: ServerRoom<S> =
    resume === undefined ? createServerRoom(game) : resumeServerRoom(resume.tick, resume.state, resume.seats);
  /** When tick 0 was due: tick k is simulated at `start + k × tickMs`. A resumed room's tick is due now. */
  let start = now() - room.tick * tickMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  /** Waiting for the next safe point; set until the loop freezes there. */
  let freezing: ((frozen: ServerRoom<S> | null) => void) | null = null;
  let frozen = false;
  /** Each connection's latest acknowledged snapshot tick (game channel 2). */
  let acks: ReadonlyMap<number, number> = new Map();
  /** The tick of the first snapshot each connection was sent: an earlier acknowledgement is not its. */
  const firstSent = new Map<number, number>();
  /** The latest snapshot states, the bases a delta may use; kept only for a game with a delta codec. */
  let history: SnapshotHistory<S> = new Map();

  /** The server's fractional tick now. */
  const serverTick = (t: number) => (t - start) / tickMs;

  function runDueTicks(): void {
    const due = Math.floor(serverTick(now()));
    if (due - room.tick > MAX_CATCH_UP_TICKS) {
      options.onSkip?.(due - room.tick - 1);
      room = { ...room, tick: due - 1 };
    }
    while (room.tick < due) {
      const began = options.onTick === undefined ? 0 : now();
      room = advance(game, room, idleTicks);
      if (room.tick % config.snapshotEvery === 0) sendSnapshot();
      options.onTick?.(now() - began);
      if (freezing !== null && game.isSafePoint(room.state, room.tick)) {
        frozen = true;
        freezing(room);
        freezing = null;
        return;
      }
    }
  }

  /** The room's snapshot to every connection; bytes are shared by connections with the same version and base. */
  function sendSnapshot(): void {
    const snapshot = snapshotOf(game, room);
    const { delta } = game;
    if (delta !== undefined) history = remember(history, room.tick, room.state);
    const sent = new Map<string, Uint8Array>();
    sendEach((to) => {
      if (!firstSent.has(to.id)) firstSent.set(to.id, room.tick);
      const base =
        delta === undefined || to.version < 2
          ? null
          : chooseBase(history, acks.get(to.id), firstSent.get(to.id), room.tick);
      const key = `${to.version}:${base ?? "keyframe"}`;
      let bytes = sent.get(key);
      if (bytes === undefined) {
        bytes = encodeGameMessage(deltaOf(snapshot, base) ?? snapshot, to.version);
        sent.set(key, bytes);
      }
      return bytes;
    });
  }

  /** The snapshot as a delta against `base`, or `null` when a keyframe is no larger. */
  function deltaOf(snapshot: SnapshotMessage, base: number | null): SnapshotMessage | null {
    const baseState = base === null ? undefined : history.get(base);
    if (base === null || baseState === undefined || game.delta === undefined) return null;
    const state = game.delta.encode(baseState, room.state);
    return state.length < snapshot.state.length ? { ...snapshot, base, state } : null;
  }

  /** Drops a connection's acknowledgement: its next snapshots are keyframes. */
  function forget(connection: number): void {
    if (!acks.has(connection)) return;
    const next = new Map(acks);
    next.delete(connection);
    acks = next;
  }

  function loop(): void {
    if (stopped || frozen) return;
    runDueTicks();
    if (frozen) return;
    const wait = (room.tick + 1) * tickMs - (now() - start);
    timer = setTimeout(loop, Math.max(0, wait));
  }
  loop();

  return {
    setSeats(seats) {
      room = setSeats(game, room, seats);
    },
    receive(from, seat, bytes, reply) {
      if (bytes.length > MAX_CLIENT_MESSAGE_BYTES) return "too-large";
      if (from.version < MIN_GAME_CHANNEL_VERSION || from.version > GAME_CHANNEL_VERSION) return "invalid";
      const message = decodeGameMessage(bytes, from.version);
      if (message === null) return "invalid";
      if (message.type === "ping") {
        const pong = { type: "pong", clientTime: message.clientTime, serverTick: serverTick(now()) } as const;
        reply(encodeGameMessage(pong, from.version));
      } else if (message.type === "inputs") {
        if (message.ack !== undefined) acks = acknowledge(acks, from.id, message.ack, room.tick);
        // On game channel 2 an input message without one says the client holds no base: keyframes next.
        else if (from.version >= 2) forget(from.id);
        if (seat !== null && message.buttons.length > 0)
          room = receiveInputs(game, room, seat, message.firstTick, message.buttons, maxAheadTicks);
      } else return "invalid"; // a server message (pong, snapshot) from a client
      return null;
    },
    acknowledged: (connection) => acks.get(connection) ?? null,
    disconnect(connection) {
      firstSent.delete(connection);
      forget(connection);
    },
    current: () => room,
    freezeAtSafePoint() {
      if (stopped) return Promise.resolve(null);
      if (frozen) return Promise.resolve(room);
      return new Promise((resolve) => {
        freezing = resolve;
      });
    },
    restart() {
      if (stopped || frozen || game.restart === undefined) return false;
      room = restartServerRoom(game, room);
      return true;
    },
    thaw() {
      if (!frozen || stopped) return;
      frozen = false;
      start = now() - room.tick * tickMs;
      loop();
    },
    stop() {
      stopped = true;
      freezing?.(null);
      freezing = null;
      clearTimeout(timer);
    },
  };
}
