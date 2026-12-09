/**
 * `probe-realtime`'s simulation (ADR-0011 → Probe game; ADR-0005 → Decision 2): squares that walk,
 * jump and stand on each other in one room with a floor and two walls (no ceiling: a jump off a
 * high tower may leave the top of the drawn room for a moment). Pure and deterministic:
 * integer sub-pixels only, so every engine computes the same state. Physics constants are per
 * second and converted at the fixed tick rate, which is part of `SIM_VERSION`.
 */

/** Fixed tick rate (ADR-0005: 256 Hz). Changing it changes `SIM_VERSION`. */
export const TICK_HZ = 256;
/** The simulation's rules version (GLOSSARY → `simVersion`). */
export const SIM_VERSION = 1;
/** Sub-pixels per pixel. */
export const SUB = 256;
export const MAX_SQUARES = 8;

/** Input bits, one byte per seat per tick. */
export const BUTTON = { left: 1, right: 2, jump: 4 } as const;
export const INPUT_MASK = BUTTON.left | BUTTON.right | BUTTON.jump;

/** `Square.ground` when standing on the floor. Seats are 0–7, so they never clash with these. */
export const FLOOR = -1;
/** `Square.ground` in the air. */
export const AIR = -2;

/** A per-second value in pixels as sub-pixels per tick (rounded once, at load). */
const perTick = (pxPerSecond: number): number => Math.round((pxPerSecond * SUB) / TICK_HZ);

export const RULES = {
  size: 40 * SUB,
  width: 960 * SUB,
  floorY: 360 * SUB,
  /** 180 px/s. */
  move: perTick(180),
  /** 540 px/s up: about 81 px high, enough to clear a square (40 px). */
  jump: perTick(540),
  /** About 1800 px/s². */
  gravity: Math.round((1800 * SUB) / (TICK_HZ * TICK_HZ)),
  /** 720 px/s. */
  maxFall: perTick(720),
  /** Spawn columns, one per seat, 70 px apart. */
  spawnX: [60, 130, 200, 270, 340, 410, 480, 550].map((px) => px * SUB),
} as const;

export interface Square {
  readonly seat: number;
  /** Top-left corner, sub-pixels. */
  readonly x: number;
  readonly y: number;
  /** Vertical speed, sub-pixels per tick; down is positive. */
  readonly vy: number;
  /** What the square stands on: a seat, `FLOOR` or `AIR`. */
  readonly ground: number;
  /** The jump button was down last tick: a jump needs a fresh press. */
  readonly jumpHeld: boolean;
}

export interface SquaresState {
  /** Sorted by seat. */
  readonly squares: readonly Square[];
}

export const EMPTY: SquaresState = { squares: [] };

interface Box {
  x: number;
  y: number;
}

const S = RULES.size;
const overlapX = (a: Box, b: Box): boolean => a.x < b.x + S && a.x + S > b.x;
const overlapY = (a: Box, b: Box): boolean => a.y < b.y + S && a.y + S > b.y;

/** Adds the seat's square at its spawn column, on top of anything already there. No-op if present. */
export function addSquare(state: SquaresState, seat: number): SquaresState {
  if (!Number.isInteger(seat) || seat < 0 || seat >= MAX_SQUARES) return state;
  if (state.squares.some((s) => s.seat === seat)) return state;
  const x = RULES.spawnX[seat] ?? 0;
  let y = RULES.floorY - S;
  // Highest first would miss a gap; walking up from the floor stacks the newcomer on any tower.
  for (const other of state.squares.toSorted((a, b) => b.y - a.y)) {
    if (overlapX({ x, y }, other) && overlapY({ x, y }, other)) y = other.y - S;
  }
  const square: Square = { seat, x, y, vy: 0, ground: AIR, jumpHeld: false };
  return { squares: [...state.squares, square].toSorted((a, b) => a.seat - b.seat) };
}

/** Removes the seat's square; riders on it fall. */
export function removeSquare(state: SquaresState, seat: number): SquaresState {
  if (!state.squares.some((s) => s.seat === seat)) return state;
  return {
    squares: state.squares.filter((s) => s.seat !== seat).map((s) => (s.ground === seat ? { ...s, ground: AIR } : s)),
  };
}

interface Body {
  readonly seat: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ground: number;
  jumpHeld: boolean;
}

/**
 * One fixed tick. `inputs[seat]` holds that seat's buttons; a missing entry is no buttons.
 * Order of work: intent → gravity → horizontal moves bottom-up (carriers take their riders
 * along) → vertical moves bottom-up (riders follow a carrier that goes down).
 */
export function step(state: SquaresState, inputs: readonly number[]): SquaresState {
  const bodies: Body[] = state.squares.map((s) => ({ ...s, vx: 0 }));
  const bySeat = new Map(bodies.map((b) => [b.seat, b]));
  const hasRider = (b: Body): boolean => bodies.some((o) => o.ground === b.seat && o.y + S === b.y && overlapX(o, b));
  const jumped = new Set<number>();

  for (const b of bodies) {
    const bits = inputs[b.seat] ?? 0;
    b.vx = ((bits & BUTTON.right) !== 0 ? RULES.move : 0) - ((bits & BUTTON.left) !== 0 ? RULES.move : 0);
    const jump = (bits & BUTTON.jump) !== 0;
    // No jump with someone standing on you: carriers stay put (ADR-0005 owner's verdict, game rules).
    if (jump && !b.jumpHeld && b.ground !== AIR && !hasRider(b)) {
      b.vy = -RULES.jump;
      b.ground = AIR;
      jumped.add(b.seat);
    }
    b.jumpHeld = jump;
    b.vy = Math.min(b.vy + RULES.gravity, RULES.maxFall);
  }

  // Lowest first, then by seat: carriers move before their riders.
  const order = bodies.toSorted((a, b) => b.y - a.y || a.seat - b.seat);

  const carried = new Map<number, number>();
  for (const b of order) {
    const riders = bodies.filter((r) => r.ground === b.seat && r.y + S === b.y && overlapX(r, b));
    const before = b.x;
    moveX(b, b.vx + (carried.get(b.seat) ?? 0), bodies);
    const moved = b.x - before;
    if (moved !== 0) for (const r of riders) if (!carried.has(r.seat)) carried.set(r.seat, moved);
  }

  // A rider stays on a carrier that goes down (a tower falls as one); an own jump detaches it.
  const startY = new Map(bodies.map((b) => [b.seat, b.y]));
  for (const b of order) {
    const carrier = b.ground >= 0 && !jumped.has(b.seat) ? bySeat.get(b.ground) : undefined;
    const carrierStart = carrier === undefined ? undefined : startY.get(carrier.seat);
    if (carrier !== undefined && carrierStart !== undefined && carrier.y > carrierStart && overlapX(b, carrier)) {
      moveY(b, carrier.y - S - b.y, bodies);
    } else {
      moveY(b, b.vy, bodies);
    }
  }

  return {
    squares: bodies.map(({ seat, x, y, vy, ground, jumpHeld }) => ({ seat, x, y, vy, ground, jumpHeld })),
  };
}

/** Moves sideways until a wall or another square. */
function moveX(b: Body, dx: number, bodies: readonly Body[]): void {
  if (dx === 0) return;
  let nx = Math.min(Math.max(b.x + dx, 0), RULES.width - S);
  for (const o of bodies) {
    if (o === b || !overlapY(o, b)) continue;
    if (dx > 0 && o.x >= b.x + S) nx = Math.min(nx, o.x - S);
    else if (dx < 0 && o.x + S <= b.x) nx = Math.max(nx, o.x + S);
  }
  b.x = nx;
}

/** Moves vertically: lands on the floor or a square, or bumps a head. Never lifts anyone. */
function moveY(b: Body, dy: number, bodies: readonly Body[]): void {
  if (dy < 0) {
    let ny = b.y + dy;
    for (const o of bodies) if (o !== b && overlapX(o, b) && o.y + S <= b.y) ny = Math.max(ny, o.y + S);
    if (ny !== b.y + dy) b.vy = 0;
    b.y = ny;
    b.ground = AIR;
    return;
  }
  let ny = b.y + dy;
  let ground = AIR;
  if (ny + S >= RULES.floorY) {
    ny = RULES.floorY - S;
    ground = FLOOR;
  }
  for (const o of bodies) {
    if (o === b || !overlapX(o, b) || o.y < b.y + S) continue;
    if (ny + S > o.y || (ny + S === o.y && ground === AIR)) {
      ny = o.y - S;
      ground = o.seat;
    }
  }
  if (ground !== AIR) b.vy = 0;
  b.y = ny;
  b.ground = ground;
}

/** FNV-1a over every field, as 32-bit words: the state hash of replays and desync checks. */
export function hashSquares(state: SquaresState, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  const mix = (n: number) => {
    const v = n | 0;
    for (let shift = 0; shift < 32; shift += 8) {
      h ^= (v >>> shift) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  mix(state.squares.length);
  for (const s of state.squares) {
    mix(s.seat);
    mix(s.x);
    mix(s.y);
    mix(s.vy);
    mix(s.ground);
    mix(s.jumpHeld ? 1 : 0);
  }
  return h >>> 0;
}

/** How a square stands, for the text description players and tests read. */
export type Footing =
  | { readonly on: "floor" }
  | { readonly on: "air" }
  | { readonly on: "square"; readonly seat: number };

export function footing(square: Square): Footing {
  if (square.ground === FLOOR) return { on: "floor" };
  if (square.ground >= 0) return { on: "square", seat: square.ground };
  return { on: "air" };
}
