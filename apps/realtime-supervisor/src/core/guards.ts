// The realtime VM's cost guards (ADR-0013 → Cost guards, item 1; ADR-0027 Decision 5), pure: the
// VM-hour cap and the egress guard counted per UTC month in Firestore (`ops/vm-hours-<yyyy-mm>`,
// `ops/egress-<yyyy-mm>`), and the cost brake the guard function sets (`ops/brake`). The shell
// (`../main.ts`) reads and adds to the counters once a minute and stops the VM when these say so.
//
// Like `supervisor.ts` it runs on the VM as plain TypeScript and imports nothing.

/** "Busy" and wind-down start this many hours before the VM-hour cap, so the VM is off by the cap. */
export const WIND_DOWN_HOURS = 0.75;

/** After the brake is set, running rooms wind down for 30 minutes; then the VM stops. */
export const BRAKE_STOP_MS = 30 * 60_000;

/** How often the shell adds to the counters and reads the guards. */
export const FLUSH_MS = 60_000;

export interface Caps {
  /** VM hours per month: 80 in prod, 12 in nonprod. */
  readonly vmHours: number;
  /** The project's share of the 200 GiB free Standard-tier egress: 160 GiB prod, 20 GiB nonprod. */
  readonly egressBytes: number;
}

/** The month a counter belongs to, in UTC: `2026-12`. */
export function monthKey(now: number): string {
  return new Date(now).toISOString().slice(0, 7);
}

/**
 * VM hours to add for a stretch of running time. Until a room has played on this boot, time counts
 * twice: ADR-0013's "a VM start for a lobby whose game never starts counts double", so lobbies that
 * wake the VM and never play reach the cap twice as fast. After the first game, the idle tail
 * before the stop counts once.
 */
export function vmHours(elapsedMs: number, playedThisBoot: boolean): number {
  if (elapsedMs <= 0) return 0;
  return ((playedThisBoot ? 1 : 2) * elapsedMs) / 3_600_000;
}

/** Interfaces that carry no traffic to the internet: loopback and Docker's bridges. */
const INTERNAL_INTERFACE = /^(?:lo|docker\d*|veth.*|br-.*)$/;

/**
 * Bytes the VM has sent to the outside since boot, from `/proc/net/dev`: the transmit bytes (the
 * ninth number) of every interface but loopback and Docker's. The supervisor and the room servers
 * share the host network, so this is all the VM's egress.
 */
export function sentBytes(netDev: string): number {
  let total = 0;
  for (const line of netDev.split("\n")) {
    const match = /^\s*([^:\s]+):\s*(.*)$/.exec(line);
    if (match?.[1] === undefined || match[2] === undefined || INTERNAL_INTERFACE.test(match[1])) continue;
    const tx = Number(match[2].trim().split(/\s+/)[8]);
    if (Number.isFinite(tx)) total += tx;
  }
  return total;
}

/** Bytes sent since the last counted reading; a counter that went back (reset) counts from 0. */
export function sentDelta(previous: number, current: number): number {
  return current >= previous ? current - previous : current;
}

export type GuardStateName = "ok" | "closed" | "wind-down" | "stop";
export type GuardReason = "vm-hour-cap" | "egress" | "brake";

export interface GuardInput {
  readonly vmHours: number;
  readonly egressBytes: number;
  /** When the cost brake was set (ms), or `null` when it is off. */
  readonly brakeSince: number | null;
  readonly now: number;
}

const RANK: Readonly<Record<GuardStateName, number>> = { ok: 0, closed: 1, "wind-down": 2, stop: 3 };

/**
 * What the guards allow: `ok`; `closed` (no new rooms, running ones play on: the egress share);
 * `wind-down` (no new rooms, running ones end soon: the VM-hour cap − 0.75 h, the brake); `stop`
 * (the VM goes off now: the VM-hour cap, the brake after 30 minutes). The lobby's "busy" state and
 * the in-room wind-down (#51, #48) read the same documents; until they land, the VM stops instead.
 */
export function guardState(input: GuardInput, caps: Caps): { state: GuardStateName; reasons: GuardReason[] } {
  const found: [GuardReason, GuardStateName][] = [];
  if (input.vmHours >= caps.vmHours) found.push(["vm-hour-cap", "stop"]);
  else if (input.vmHours >= caps.vmHours - WIND_DOWN_HOURS) found.push(["vm-hour-cap", "wind-down"]);
  if (input.egressBytes >= caps.egressBytes) found.push(["egress", "closed"]);
  if (input.brakeSince !== null)
    found.push(["brake", input.now - input.brakeSince >= BRAKE_STOP_MS ? "stop" : "wind-down"]);
  let state: GuardStateName = "ok";
  for (const [, s] of found) if (RANK[s] > RANK[state]) state = s;
  return { state, reasons: found.map(([r]) => r) };
}

/**
 * How long a guarded VM must report no rooms before it stops. One failed container listing or one
 * slow `/health` reads as "no rooms"; like the idle stop, the guard waits several rounds (5 s each)
 * before it ends what may be live games.
 */
export const GUARD_EMPTY_STOP_MS = 60_000;

/**
 * Whether the guards stop the VM now: at `stop` at once; under `closed` or `wind-down` once it has
 * reported no rooms for `GUARD_EMPTY_STOP_MS` (`noRoomsMs`: the idle clock), so a boot into a
 * guarded month stops within a minute instead of idling for 15.
 */
export function guardStop(state: GuardStateName, noRoomsMs: number): boolean {
  return state === "stop" || (state !== "ok" && noRoomsMs >= GUARD_EMPTY_STOP_MS);
}

/** Whether a guard check's new state is worth an Error Reporting email: it starts acting, or gets stronger. */
export function guardAlert(last: GuardStateName, next: GuardStateName): boolean {
  return next !== last && next !== "ok";
}

/** The outcome of the previous guard check: none yet this boot, a success, or a failure. */
export type CheckOutcome = "boot" | "ok" | "failed";

/**
 * Whether a failed guard check is reported to Error Reporting (an email): the first failure of a
 * boot or after a success. Repeats are plain ERROR lines, so a long Firestore outage sends one email.
 */
export function reportFailure(previous: CheckOutcome): boolean {
  return previous !== "failed";
}

// --- Caps -----------------------------------------------------------------------------------

/** A cap as read from instance metadata: absent, unreadable after retries, or its text. */
export type CapRead =
  | { readonly kind: "missing" }
  | { readonly kind: "error"; readonly error: string }
  | { readonly kind: "value"; readonly text: string };

/**
 * A cap from metadata. A positive finite number is the cap. An absent attribute is no cap without
 * an alert (a VM booted before the caps existed). Anything else is no cap with an alert, since the
 * guard is then off where it should act.
 */
export function parseCap(name: string, read: CapRead): { cap: number; alert: string | null } {
  if (read.kind === "missing") return { cap: Number.POSITIVE_INFINITY, alert: null };
  if (read.kind === "error")
    return {
      cap: Number.POSITIVE_INFINITY,
      alert: `cost guards: cap ${name} not enforced (unreadable: ${read.error})`,
    };
  const value = Number(read.text.trim());
  if (read.text.trim() !== "" && Number.isFinite(value) && value > 0) return { cap: value, alert: null };
  return {
    cap: Number.POSITIVE_INFINITY,
    alert: `cost guards: cap ${name} not enforced (not a positive number: "${read.text}")`,
  };
}

// --- Flushing the counters ------------------------------------------------------------------

/** What has been counted this boot: time up to `countedTo`, sent bytes up to the reading `lastSent`. */
export interface FlushState {
  readonly countedTo: number;
  readonly lastSent: number;
}

/** The flush record on the host (`/state/guard-flushed`), or `null` when it is absent or unreadable. */
export function parseFlushRecord(text: string): FlushState | null {
  try {
    const parsed: unknown = JSON.parse(text);
    const r = record(parsed);
    const at = r?.["countedTo"];
    const sent = r?.["lastSent"];
    if (typeof at === "number" && typeof sent === "number" && Number.isFinite(at) && Number.isFinite(sent) && sent >= 0)
      return { countedTo: at, lastSent: sent };
  } catch {
    // Absent or garbled: a fresh start.
  }
  return null;
}

/**
 * Where this boot's counting starts. Fresh boot: the boot time and 0 bytes (the kernel's counters
 * start at boot, so the boot's own traffic counts). A supervisor restarted in the same boot goes on
 * from its last flush, so no stretch and no byte is counted twice or lost.
 */
export function resumeFlush(bootAt: number, stored: FlushState | null): FlushState {
  return stored !== null && stored.countedTo >= bootAt ? stored : { countedTo: bootAt, lastSent: 0 };
}

/**
 * One flush: the writes that add everything since `state` to this month's counters, and the state
 * to keep once they are committed. A failed commit keeps the old state, so the next flush counts
 * the whole stretch.
 */
export function flushStep(
  project: string,
  state: FlushState,
  now: number,
  sentNow: number,
  playedThisBoot: boolean,
): { month: string; writes: unknown[]; next: FlushState } {
  const month = monthKey(now);
  return {
    month,
    writes: incrementWrites(
      project,
      month,
      vmHours(now - state.countedTo, playedThisBoot),
      sentDelta(state.lastSent, sentNow),
    ),
    next: { countedTo: now, lastSent: sentNow },
  };
}

// --- Firestore REST values ------------------------------------------------------------------

function record(value: unknown): Readonly<Record<string, unknown>> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a non-array object read field by field, each checked
  return value as Readonly<Record<string, unknown>>;
}

function field(doc: unknown, name: string): Readonly<Record<string, unknown>> | undefined {
  return record(record(record(doc)?.["fields"])?.[name]);
}

/** A counter field of a Firestore document (REST form); 0 when the document or field is absent. */
export function counterOf(doc: unknown, name: string): number {
  const value = field(doc, name);
  const n = Number(value?.["integerValue"] ?? value?.["doubleValue"]);
  return Number.isFinite(n) ? n : 0;
}

/**
 * When `ops/brake` was set (ms), or `null` when it is absent or off. The document is the one the
 * guard function writes (`apps/budget-guard/src/core/guard.ts` → `flagFields`): `on` a
 * `booleanValue` (`true`) and `since` a `timestampValue`, plus fields read only by people. A brake
 * without a readable `since` counts from 0, so it stops the VM at once.
 */
export function flagSince(doc: unknown): number | null {
  if (field(doc, "on")?.["booleanValue"] !== true) return null;
  const at = field(doc, "since")?.["timestampValue"];
  const since = typeof at === "string" ? Date.parse(at) : Number.NaN;
  return Number.isFinite(since) ? since : 0;
}

/** The Firestore `commit` writes that add to this month's counters, atomically. */
export function incrementWrites(project: string, month: string, hours: number, bytes: number): unknown[] {
  const doc = (id: string): string => `projects/${project}/databases/(default)/documents/ops/${id}`;
  return [
    {
      transform: {
        document: doc(`vm-hours-${month}`),
        fieldTransforms: [{ fieldPath: "hours", increment: { doubleValue: hours } }],
      },
    },
    {
      transform: {
        document: doc(`egress-${month}`),
        fieldTransforms: [{ fieldPath: "bytes", increment: { integerValue: String(Math.round(bytes)) } }],
      },
    },
  ];
}
