// Functional core spike: a pure, deterministic fixed-point step shared by server, browser and tests.
// Integer math only (ADR-0005): positions in 1/256 px, no Math.sin/exp, no floats in the rules.

export const FIXED = 256;
export const FLOOR_Y = 200 * FIXED;
export const GRAVITY = 3; // per tick, in fixed units
export const MOVE = (2 * FIXED) / 4;
export const JUMP = (-6 * FIXED) / 4;

export const Input = { left: 1, right: 2, jump: 4 } as const;

export type Player = Readonly<{ x: number; y: number; vy: number; grounded: boolean }>;
export type State = Readonly<{ tick: number; players: readonly Player[] }>;

export const initialState = (playerCount: number): State => ({
  tick: 0,
  players: Array.from({ length: playerCount }, (_, i) => ({ x: i * 32 * FIXED, y: FLOOR_Y, vy: 0, grounded: true })),
});

const stepPlayer = (p: Player, input: number): Player => {
  const dx = (input & Input.right ? MOVE : 0) - (input & Input.left ? MOVE : 0);
  const vy = p.grounded && input & Input.jump ? JUMP : p.vy + GRAVITY;
  const y = p.y + vy;
  if (y >= FLOOR_Y) return { x: p.x + dx, y: FLOOR_Y, vy: 0, grounded: true };
  return { x: p.x + dx, y, vy, grounded: false };
};

/** step(state, inputs) -> state. inputs[i] is the action bitmask of player i; a missing input means idle. */
export const step = (state: State, inputs: readonly number[]): State => ({
  tick: state.tick + 1,
  players: state.players.map((p, i) => stepPlayer(p, inputs[i] ?? 0)),
});

/** FNV-1a over every integer of the state: equal hashes on Node and in browsers prove determinism. */
export const hashState = (state: State): number => {
  let h = 0x811c9dc5;
  const mix = (v: number): void => {
    h = Math.imul(h ^ (v & 0xff), 0x01000193);
    h = Math.imul(h ^ ((v >>> 8) & 0xff), 0x01000193);
    h = Math.imul(h ^ ((v >>> 16) & 0xff), 0x01000193);
    h = Math.imul(h ^ (v >>> 24), 0x01000193);
  };
  mix(state.tick);
  for (const p of state.players) {
    mix(p.x);
    mix(p.y);
    mix(p.vy);
    mix(p.grounded ? 1 : 0);
  }
  return h >>> 0;
};

/** Seeded xorshift32: the only randomness the core may use, passed in explicitly. */
export const nextRandom = (seed: number): number => {
  let x = seed | 0 || 1;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
};

/** Replays a seeded scripted session (ticks x players) and returns the final state. */
export const replay = (seed: number, ticks: number, playerCount: number): State => {
  let state = initialState(playerCount);
  let rng = seed;
  for (let t = 0; t < ticks; t++) {
    const inputs: number[] = [];
    for (let i = 0; i < playerCount; i++) {
      rng = nextRandom(rng);
      inputs.push(rng & 7);
    }
    state = step(state, inputs);
  }
  return state;
};
