// The room server's metrics line (ADR-0013 → Observability; engineering.md → Observability): once
// a minute, one log line per game the process holds rooms of or saw activity for, from which
// `infra/bootstrap/observability.tf` builds log-based metrics. Labels are `pool`, `build` (the
// logger's base fields) and `game`; never a room code or a player. Pure: the shell counts.
import type { LogFields } from "./log.ts";

/** How often the shell writes the metrics lines. */
export const METRICS_INTERVAL_MS = 60_000;
/** The lines' `message`; the log-based metrics filter on it. */
export const METRICS_MESSAGE = "room server metrics";
/** Tick durations kept per game and minute; past it the minute's p99 is of the first ones. */
export const MAX_TICK_SAMPLES = 65_536;

/** One game's minute in this process. */
export interface GameMinute {
  readonly game: string;
  /** Rooms of the game in this process now. */
  readonly rooms: number;
  /** Connected members of those rooms now. */
  readonly players: number;
  /** Control and game messages from members of those rooms this minute. */
  readonly messages: number;
  /** Joins of a member whose connection dropped in this process this minute. */
  readonly reconnects: number;
  /** Durations of the game's simulation ticks this minute (ms); empty for games without a loop. */
  readonly tickMs: readonly number[];
}

/** The `p`-th percentile (0 < p ≤ 100) by nearest rank, or `null` for no values. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] ?? null;
}

/** Appends `values` to `samples` up to `max` (the shell's bounded buffer). */
export function addSamples(samples: number[], values: readonly number[], max: number = MAX_TICK_SAMPLES): void {
  const room = max - samples.length;
  if (room <= 0) return;
  for (const value of values.length <= room ? values : values.slice(0, room)) samples.push(value);
}

/** Whether a game's minute is worth a line: it has rooms, or something happened. */
function active(minute: GameMinute): boolean {
  return minute.rooms > 0 || minute.messages > 0 || minute.reconnects > 0 || minute.tickMs.length > 0;
}

/**
 * The minute's metrics lines, one per active game: fields to log under `METRICS_MESSAGE`.
 * `tickP99Ms` (rounded to µs) is present only for a game whose loop ran.
 */
export function metricsLines(minutes: readonly GameMinute[]): LogFields[] {
  return minutes.filter(active).map((m) => {
    const p99 = percentile(m.tickMs, 99);
    return {
      game: m.game,
      rooms: m.rooms,
      players: m.players,
      messages: m.messages,
      reconnects: m.reconnects,
      ...(p99 === null ? {} : { tickP99Ms: Math.round(p99 * 1000) / 1000 }),
    };
  });
}
