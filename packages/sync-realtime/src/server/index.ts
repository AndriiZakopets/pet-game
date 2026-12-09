/**
 * The `sync-realtime` server shell (ADR-0005; ADR-0017 → Sync kits): one room's fixed-tick loop on
 * timers, never a busy wait (engineering.md → Performance budgets: shared-core VMs throttle it).
 * Rules live in `../core`; this file owns the clock, decodes the game channel and sends
 * snapshots. The room server decides who is seated and how bytes reach each client.
 */
import {
  type RealtimeConfig,
  type RealtimeGame,
  type ServerRoom,
  advance,
  createServerRoom,
  decodeGameMessage,
  encodeGameMessage,
  msToTicks,
  receiveInputs,
  setSeats,
  snapshotOf,
} from "@pet-game/sync-realtime";

/** Game messages larger than this are dropped unread. */
export const MAX_CLIENT_MESSAGE_BYTES = 128;

/** Why a client's game message was dropped; the caller logs it (security-privacy.md → Server authority 2). */
export type DroppedMessage = "too-large" | "invalid";
/** A late loop catches up at most this many ticks at once; further behind, it skips ahead. */
const MAX_CATCH_UP_TICKS = 64;

export interface RealtimeRoomOptions<S> {
  readonly game: RealtimeGame<S>;
  readonly config: RealtimeConfig;
  /** Sends a netcode snapshot to every client of the room. */
  readonly broadcast: (bytes: Uint8Array) => void;
  /** A monotonic clock in milliseconds (`performance.now`). */
  readonly now?: () => number;
  /** Told when the loop fell behind and skipped ticks. */
  readonly onSkip?: (ticks: number) => void;
}

export interface RealtimeRoom<S> {
  /** The seated players (GLOSSARY → seat); others watch. */
  setSeats(seats: readonly number[]): void;
  /**
   * One game message from a client. `seat` is the sender's seat, or `null` for a spectator,
   * whose inputs are ignored; `reply` answers the sender on the channel the message came on.
   * Returns why the message was dropped, or `null` when it was taken.
   */
  receive(seat: number | null, bytes: Uint8Array, reply: (bytes: Uint8Array) => void): DroppedMessage | null;
  /** The last simulated tick and its state. */
  current(): ServerRoom<S>;
  stop(): void;
}

export function startRealtimeRoom<S>(options: RealtimeRoomOptions<S>): RealtimeRoom<S> {
  const { game, config, broadcast } = options;
  const now = options.now ?? (() => performance.now());
  const tickMs = 1_000 / game.tickHz;
  const idleTicks = msToTicks(config.idleAfterMs, game.tickHz);
  const maxAheadTicks = msToTicks(config.maxAheadMs, game.tickHz);
  const start = now();
  let room = createServerRoom(game);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  /** The server's tick timeline: tick k is simulated at `start + k × tickMs`. */
  const serverTick = (t: number) => (t - start) / tickMs;

  function runDueTicks(): void {
    const due = Math.floor(serverTick(now()));
    if (due - room.tick > MAX_CATCH_UP_TICKS) {
      options.onSkip?.(due - room.tick - 1);
      room = { ...room, tick: due - 1 };
    }
    while (room.tick < due) {
      room = advance(game, room, idleTicks);
      if (room.tick % config.snapshotEvery === 0) broadcast(encodeGameMessage(snapshotOf(game, room)));
    }
  }

  function loop(): void {
    if (stopped) return;
    runDueTicks();
    const wait = (room.tick + 1) * tickMs - (now() - start);
    timer = setTimeout(loop, Math.max(0, wait));
  }
  loop();

  return {
    setSeats(seats) {
      room = setSeats(game, room, seats);
    },
    receive(seat, bytes, reply) {
      if (bytes.length > MAX_CLIENT_MESSAGE_BYTES) return "too-large";
      const message = decodeGameMessage(bytes);
      if (message === null) return "invalid";
      if (message.type === "ping") {
        reply(encodeGameMessage({ type: "pong", clientTime: message.clientTime, serverTick: serverTick(now()) }));
      } else if (message.type === "inputs") {
        if (seat !== null) room = receiveInputs(game, room, seat, message.firstTick, message.buttons, maxAheadTicks);
      } else return "invalid"; // a server message (pong, snapshot) from a client
      return null;
    },
    current: () => room,
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
