// The MVP demo level (#263; design.md → Demo level): its solution replays reach the exit, the
// two-seat one also with human timing errors; one player alone cannot finish it; and the states a
// group can get into on the way stay finishable without a restart.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { initCamera } from "../camera.ts";
import { overlaps } from "../contact.ts";
import { fx, toNumber } from "../fixed.ts";
import { decodeGolden } from "../golden.ts";
import type { LevelObject, Plate } from "../level.ts";
import { bodyBox, restingSeat } from "../movement.ts";
import type { Replay } from "../replay.ts";
import { type HurtomState, INPUT, TICK_TUNING, initState, levelResult, respawnPoint, step } from "../sim.ts";
import { BODY_PX, TILE_PX, VIEW_WIDTH_PX } from "../world.ts";
import { levelById } from "./index.ts";

const found = levelById("demo");
if (found === undefined) throw new Error("the demo level is not registered");
const level = found;
function objectNamed<K extends LevelObject["kind"]>(id: string, kind: K): Extract<LevelObject, { kind: K }> {
  const object = level.objects.find((o): o is Extract<LevelObject, { kind: K }> => o.id === id && o.kind === kind);
  if (object === undefined) throw new Error(`the demo level has no ${kind} ${id}`);
  return object;
}
const button1 = objectNamed("button1", "plate");
const gate = objectNamed("gate", "gate");
const button2 = objectNamed("button2", "plate");
const { left, right, jump } = INPUT;

const px = toNumber;
const FLOOR = (level.rows - 1) * TILE_PX; // the floor's top, 272
const STAND = FLOOR - BODY_PX; // y of a body standing on the floor, 248
const SHELF_TOP = px(button1.box.y) + px(button1.box.h); // button 1 lies on the shelf
const SHELF = { left: 528, right: 608 }; // columns 33 to 37, checked below
const GATE_LEFT = px(gate.box.x);
const GATE_RIGHT = GATE_LEFT + px(gate.box.w);
const GATE_TICKS = TICK_TUNING.gateTicks;
/** The left edges of a body that stands on a plate: it overlaps the plate's rectangle. */
const holding = (plate: Plate) => ({ lo: px(plate.box.x) - BODY_PX + 1, hi: px(plate.box.x) + px(plate.box.w) - 1 });
const tile = (col: number, row: number) => level.tiles[row * level.cols + col];

const x = (s: HurtomState, seat: number) => px(s.seats[seat]?.x ?? fx(0));
const y = (s: HurtomState, seat: number) => px(s.seats[seat]?.y ?? fx(0));

/** mulberry32: a small seeded generator (as `replays/record.ts`). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Bodies at rest at the given top-left corners (whole pixels), the camera centred on them, objects as given. */
function placed(bodies: readonly (readonly [number, number])[], objects?: readonly number[]): HurtomState {
  const start = initState(level, bodies.length);
  const seats = bodies.map(([bx, by]) => restingSeat(fx(bx), fx(by)));
  return {
    ...start,
    seats,
    objects: objects ?? start.objects,
    camera: initCamera(
      level,
      seats.map((s) => s.x),
    ),
  };
}

/** One part of a seat's plan: hold `input` until `until` holds at the start of a tick, or for `ticks` ticks. */
interface Move {
  readonly input: number;
  readonly until?: (s: HurtomState) => boolean;
  readonly ticks?: number;
}
const hold = (input: number, ticks: number): Move => ({ input, ticks });
const when = (input: number, until: (s: HurtomState) => boolean): Move => ({ input, until });
/** A hop to the right over a body, or the pit: right and jump held past the landing. */
const hop = hold(right | jump, 170);

/** Steps `state` with each seat following its plan in order (no input once done) until the level is complete or `limit` ticks. */
function drive(state: HurtomState, plans: readonly (readonly Move[])[], limit: number): HurtomState {
  const at = plans.map(() => 0);
  const since = plans.map(() => 0);
  let s = state;
  for (let t = 0; t < limit && s.doneTick === 0; t++) {
    const now = s;
    const inputs = plans.map((plan, i) => {
      for (let move = plan[at[i] ?? 0]; move !== undefined; move = plan[at[i] ?? 0]) {
        const done = move.ticks !== undefined ? (since[i] ?? 0) >= move.ticks : (move.until?.(now) ?? true);
        if (!done) {
          since[i] = (since[i] ?? 0) + 1;
          return move.input;
        }
        at[i] = (at[i] ?? 0) + 1;
        since[i] = 0;
      }
      return 0;
    });
    s = step(level, s, inputs);
  }
  return s;
}

/** Plays a replay on the demo level; the state after its last tick. */
function play(replay: Replay): HurtomState {
  let s = initState(level, replay.seats);
  for (const inputs of replay.inputs) s = step(level, s, inputs);
  return s;
}

/**
 * The replay with every change of a seat's input moved by up to `k` ticks either way, each on its
 * own (so the errors do not add up), in the seat's order: a person who presses and releases a
 * little early or late.
 */
function jittered(replay: Replay, seed: number, k: number): Replay {
  const next = random(seed);
  const ticks = replay.inputs.length;
  const inputs = Array.from({ length: ticks }, () => Array.from({ length: replay.seats }, () => 0));
  for (let seat = 0; seat < replay.seats; seat++) {
    const runs: { input: number; end: number }[] = [];
    replay.inputs.forEach((row, t) => {
      const input = row[seat] ?? 0;
      const last = runs.at(-1);
      if (last?.input === input) last.end = t + 1;
      else runs.push({ input, end: t + 1 });
    });
    let start = 0;
    runs.forEach((run, j) => {
      const moved = run.end + Math.round((next() * 2 - 1) * k);
      const end = j === runs.length - 1 ? ticks : Math.min(ticks, Math.max(start + 1, moved));
      for (const row of inputs.slice(start, end)) row[seat] = run.input;
      start = end;
    });
  }
  return { ...replay, inputs };
}

const golden = (file: string) =>
  decodeGolden(JSON.parse(readFileSync(new URL(`../../replays/${file}`, import.meta.url), "utf8"))).replay;
const twoSeats = golden("demo-two-seats.json");
const eightSeats = golden("demo-eight-seats.json");

describe("the demo level's layout (design.md → Demo level)", () => {
  it("is two views wide and has a pit, a shelf, a gate as high as the view and two buttons that open it", () => {
    expect(level.cols * TILE_PX).toBe(2 * VIEW_WIDTH_PX + 2 * TILE_PX);
    const pit = Array.from({ length: level.cols }, (_, c) => c).filter((c) => tile(c, level.rows - 1) === 0);
    expect(pit).toEqual([21, 22, 23, 24]);
    const shelf = Array.from({ length: level.cols }, (_, c) => c).filter(
      (c) => tile(c, 11) === 1 && c > 0 && c < level.cols - 1,
    );
    expect(shelf.map((c) => c * TILE_PX)).toEqual([528, 544, 560, 576, 592]);
    expect(SHELF.right).toBe(((shelf.at(-1) ?? 0) + 1) * TILE_PX);
    expect(SHELF.left).toBe((shelf[0] ?? 0) * TILE_PX);
    // The gate closes the floor from the top of the level down to the floor: nothing goes over it.
    expect([px(gate.box.y), px(gate.box.y) + px(gate.box.h)]).toEqual([0, FLOOR]);
    expect([button1.links, button2.links, gate.sources]).toEqual([["gate"], ["gate"], [0, 2]]);
    expect(px(button1.box.x)).toBeGreaterThanOrEqual(SHELF.left);
    expect(px(button1.box.x) + px(button1.box.w)).toBeLessThanOrEqual(SHELF.right);
    expect(px(button2.box.x)).toBeGreaterThan(GATE_RIGHT);
    expect(px(level.exit.x)).toBeGreaterThan(px(button2.box.x));
  });

  it("puts the shelf 96 px above the floor: out of one jump's reach (87 px), within reach from a carrier's head (111 px)", () => {
    expect(FLOOR - SHELF_TOP).toBe(96);
    expect(FLOOR - SHELF_TOP).toBeGreaterThan(87);
    expect(FLOOR - SHELF_TOP).toBeLessThanOrEqual(111);
  });

  it("puts no spawn or respawn point where a body standing on a button would cover it (#263, the note from #73)", () => {
    for (const point of level.respawns) {
      const body = bodyBox(point);
      expect(
        [button1, button2].filter((b) => overlaps(body, b.box)),
        `point at ${px(point.x)}`,
      ).toEqual([]);
      for (const plate of [button1, button2]) {
        const range = holding(plate);
        // A holder standing anywhere on the plate leaves the point free.
        for (const hx of [range.lo, range.hi]) {
          const holder = bodyBox({ x: fx(hx), y: fx(px(plate.box.y) + px(plate.box.h) - BODY_PX) });
          expect(overlaps(body, holder), `point at ${px(point.x)}, holder at ${hx}`).toBe(false);
        }
      }
    }
  });

  it("respawns a player on the floor at every camera position, never on the shelf or in the gate", () => {
    const end = level.cols * TILE_PX - VIEW_WIDTH_PX;
    const sides = new Set<string>();
    for (let cam = 0; cam <= end; cam += 4) {
      const point = respawnPoint(level, { x: fx(cam) });
      expect(px(point.y)).toBe(STAND);
      const col = Math.floor(px(point.x) / TILE_PX);
      expect([tile(col, level.rows - 1), tile(col + 1, level.rows - 1)]).toEqual([1, 1]);
      expect(overlaps(bodyBox(point), gate.box)).toBe(false);
      sides.add(px(point.x) < GATE_LEFT ? "near" : "far");
    }
    // Beyond the gate once the camera is there, so a player who falls joins the group that passed.
    expect([...sides]).toEqual(["near", "far"]);
  });
});

describe("the demo level's solutions", () => {
  it.each([
    ["two seats", twoSeats, 2],
    ["eight seats", eightSeats, 8],
  ] as const)("the %s replay brings every player to the exit with no fall", (_, replay, seats) => {
    const end = play(replay);
    expect(end.doneTick).toBeGreaterThan(0);
    expect(levelResult(end)?.players).toEqual(Array.from({ length: seats }, (__, seat) => ({ seat, respawns: 0 })));
  });

  it("the two-seat replay still finishes when every press and release comes up to 10 ticks (39 ms) early or late", () => {
    const runs = 100;
    const finished = Array.from({ length: runs }, (_, seed) => play(jittered(twoSeats, seed + 1, 10)).doneTick > 0);
    // Open-loop input cannot correct itself as a person does, so an odd run may miss; nearly all finish.
    expect(finished.filter(Boolean).length).toBeGreaterThanOrEqual(95);
  });
});

describe("one player alone cannot finish the demo level", () => {
  it("cannot reach the shelf: no jump from the floor, standing or running, lands on it", () => {
    for (let start = 400; start <= 680; start += 4) {
      for (const input of [jump, jump | right, jump | left]) {
        let s = placed([[start, STAND]]);
        let highest = STAND;
        for (let t = 0; t < 200; t++) {
          s = step(level, s, [input]);
          highest = Math.min(highest, y(s, 0));
        }
        expect(highest, `from ${start}, input ${input}`).toBeGreaterThan(SHELF_TOP - BODY_PX);
        expect(s.objects).toEqual([0, 0, 0]);
      }
    }
  });

  it("never opens the gate or gets past it in 24 runs of 40 s of random play", () => {
    const choices = [right, right, right | jump, right | jump, jump, left, left | jump, 0];
    for (let seed = 1; seed <= 24; seed++) {
      const next = random(seed);
      let s = initState(level, 1);
      let input = 0;
      for (let t = 0; t < 40 * 256; t++) {
        if (next() < 4 / 256) input = choices[Math.floor(next() * choices.length)] ?? 0;
        s = step(level, s, [input]);
        expect(s.objects[2]).toBe(0);
        if (s.objects[1] !== 0 || x(s, 0) + BODY_PX > GATE_LEFT) throw new Error(`seed ${seed}, tick ${t + 1}`);
      }
      expect(s.doneTick).toBe(0);
    }
  });

  it.each([
    ["standing at the plate's far end", holding(button1).hi, right],
    ["running from its near end", holding(button1).lo, right],
    ["jumping off it", holding(button1).hi, right | jump],
  ])("the holder of button 1 cannot run through the closing gate: %s", (_, start, input) => {
    let s = placed(
      [
        [start, SHELF_TOP - BODY_PX],
        [440, STAND],
      ],
      [1, GATE_TICKS, 0],
    );
    for (let t = 0; t < 512; t++) {
      s = step(level, s, [input, 0]);
      expect(x(s, 0) + BODY_PX).toBeLessThanOrEqual(GATE_LEFT);
    }
    expect(s.objects).toEqual([0, 0, 0]);
    expect(y(s, 0)).toBe(STAND);
  });
});

describe("the demo level stays finishable without a restart", () => {
  it("a player left behind the closed gate: the one beyond walks back onto button 2", () => {
    // The camera holds them at most a view apart: the furthest behind stands before the pit.
    const s = placed([
      [232, STAND],
      [720, STAND],
    ]);
    const end = drive(
      s,
      [
        [when(right, (n) => x(n, 0) >= 300), hop, when(right, (n) => x(n, 0) >= 700), hop, hold(right, 600)],
        [when(right, (n) => x(n, 1) >= 744), when(0, (n) => x(n, 0) >= 780), hold(right, 600)],
      ],
      4000,
    );
    expect(end.doneTick).toBeGreaterThan(0);
  });

  it("seven players in the exit and one behind the gate: one of them comes back for button 2", () => {
    const inExit = [1016, 992, 968, 944, 920, 896, 872].map((bx) => [bx, STAND] as const);
    const s = placed([[528, STAND], ...inExit]);
    const end = drive(
      s,
      [
        [when(right, (n) => x(n, 0) >= 700), hop, hold(right, 600)],
        [],
        [],
        [],
        [],
        [],
        [],
        // The last in line walks back, holds button 2 until the straggler is past, then hops onto the line.
        [
          when(left, (n) => x(n, 7) <= 748),
          when(0, (n) => x(n, 0) >= 820),
          when(right, (n) => x(n, 7) >= 800),
          hop,
          hold(right, 400),
        ],
      ],
      4000,
    );
    expect(end.doneTick).toBeGreaterThan(0);
  });

  it("a player who falls into the pit after the other passed the gate respawns beyond it", () => {
    const s = placed([
      [420, STAND],
      [720, STAND],
    ]);
    let fell = drive(s, [[hold(left, 200)], []], 200);
    expect(fell.seats[0]?.fallen).toBeGreaterThan(0);
    fell = drive(fell, [[], []], TICK_TUNING.respawnTicks + 2);
    expect([x(fell, 0), fell.seats[0]?.respawns]).toEqual([800, 1]);
    const end = drive(fell, [[hold(right, 600)], [hold(right, 600)]], 1000);
    expect(end.doneTick).toBeGreaterThan(0);
  });

  it("the holder of button 1 and a player at the far edge of the view: both can still finish", () => {
    const start = holding(button1).lo;
    const s = placed(
      [
        [start, SHELF_TOP - BODY_PX],
        [start + VIEW_WIDTH_PX - BODY_PX, STAND],
      ],
      [1, GATE_TICKS, 0],
    );
    const end = drive(
      s,
      [
        [when(0, (n) => n.objects[2] === 1), when(right, (n) => x(n, 0) >= 690), hop, hold(right, 600)],
        [when(left, (n) => x(n, 1) <= 748), when(0, (n) => x(n, 0) >= 780), hold(right, 600)],
      ],
      4000,
    );
    expect(end.doneTick).toBeGreaterThan(0);
  });

  it("a tower of four walked under the shelf does not jam: the top falls off and everyone walks out", () => {
    const at = SHELF.left - BODY_PX - 4;
    let s = placed([
      [at, STAND],
      [at, STAND - BODY_PX],
      [at, STAND - 2 * BODY_PX],
      [at, STAND - 3 * BODY_PX],
    ]);
    s = drive(s, [[hold(right, 300)], [], [], []], 300);
    expect(s.seats.map((seat) => seat.fallen)).toEqual([0, 0, 0, 0]);
    s = drive(s, [[hold(left, 500)], [hold(left, 500)], [hold(left, 500)], [hold(left, 500)]], 500);
    for (let seat = 0; seat < 4; seat++) expect(x(s, seat) + BODY_PX).toBeLessThanOrEqual(SHELF.left);
  });
});
