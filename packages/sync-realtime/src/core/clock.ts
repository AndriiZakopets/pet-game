/**
 * Clock sync and the adaptive input delay (ADR-0005 → Decision 3), pure. A ping carries the
 * client's time; the pong adds the server's tick. Half the round trip later the server is that
 * far ahead, so each sample gives an offset from the client's clock to the server's tick timeline.
 * The sample with the smallest round trip among the latest few is the most trustworthy.
 */

/** Samples kept; the best of them is used. */
export const CLOCK_SAMPLES = 8;

export interface ClockSample {
  readonly rttMs: number;
  /** Server tick = client time (ms) × tickHz / 1000 + `offsetTicks`. */
  readonly offsetTicks: number;
}

export interface Clock {
  /** Oldest first. */
  readonly samples: readonly ClockSample[];
}

export const EMPTY_CLOCK: Clock = { samples: [] };

export interface Pong {
  /** Client time when the ping left, ms. */
  readonly sentAt: number;
  /** Client time when the pong arrived, ms. */
  readonly receivedAt: number;
  /** The server's (fractional) tick when it answered. */
  readonly serverTick: number;
}

export function addClockSample(clock: Clock, pong: Pong, tickHz: number): Clock {
  const rttMs = Math.max(0, pong.receivedAt - pong.sentAt);
  const serverNow = pong.serverTick + (rttMs / 2) * (tickHz / 1_000);
  const sample: ClockSample = { rttMs, offsetTicks: serverNow - pong.receivedAt * (tickHz / 1_000) };
  return { samples: [...clock.samples, sample].slice(-CLOCK_SAMPLES) };
}

/** The sample with the smallest round trip; the newest of equals. `null` before the first pong. */
export function bestSample(clock: Clock): ClockSample | null {
  let best: ClockSample | null = null;
  for (const s of clock.samples) if (best === null || s.rttMs <= best.rttMs) best = s;
  return best;
}

/** The server's tick (fractional) at client time `now`, or `null` before the first pong. */
export function serverTickAt(clock: Clock, now: number, tickHz: number): number | null {
  const best = bestSample(clock);
  return best === null ? null : now * (tickHz / 1_000) + best.offsetTicks;
}

/**
 * Input delay in ticks (GLOSSARY → input delay): about the round trip plus one tick, capped at
 * `capMs`, and never less than the trip to the server plus one tick, so an input can arrive in time.
 */
export function inputDelayTicks(rttMs: number, tickHz: number, capMs: number): number {
  const perMs = tickHz / 1_000;
  const trip = Math.ceil((rttMs / 2) * perMs) + 1;
  const auto = Math.ceil(rttMs * perMs) + 1;
  return Math.max(trip, Math.min(auto, Math.ceil(capMs * perMs)));
}
