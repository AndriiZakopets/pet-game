// Deterministic fixed-step simulation (the "functional core" of the prototype).
// step(state, inputs, opts) -> new state. Never mutates its arguments, no I/O,
// no clock, no randomness. All positions/velocities are integers in sub-pixel
// units (1 px = SUB units), so results are bit-identical on every JS engine.

export const SUB = 256;
// Tick rate is a prototype-wide setting (see setTickRate). `let` exports are live
// bindings, so every importer sees the current value.
export let TICK_HZ = 60;
export let TICK_MS = 1000 / TICK_HZ;

export const BTN = { LEFT: 1, RIGHT: 2, JUMP: 4 };
export const KIND = { PLAYER: 0, CRATE: 1 };
export const NO_GROUND = -1;
export const STATIC_GROUND = 0;

const px = (v) => Math.round(v * SUB); // constants only

export const C = {
  PLAYER_W: px(24),
  PLAYER_H: px(24),
  CRATE_W: px(48),
  CRATE_H: px(40),
  // Per-tick values, derived from per-second physics by setTickRate (60 Hz below).
  MOVE: px(3), // 180 px/s
  PUSH: px(1.5), // 90 px/s, speed while pushing a crate
  GRAVITY: px(0.5), // 1800 px/s²
  JUMP: px(9), // 540 px/s, apex ≈ 81–86 px: one player cannot reach the ledge alone
  // Assists (forgiveness). Times are converted to ticks by setTickRate.
  CORNER: px(6), // a head or feet clipping a corner by up to this much slides around / steps up
  COYOTE_MS: 80, // a jump still works this long after walking off an edge
  BUFFER_MS: 100, // a jump pressed this long before landing happens on landing
  COYOTE_TICKS: 5,
  BUFFER_TICKS: 6,
  FALL_BLOCK: px(48), // no jump while a body falls toward your head from this close
  MAX_FALL: px(12), // 720 px/s
  CRATE_PUSHERS: 2, // the crate moves only when two players push it together
};

/**
 * Prototype-only: switch the fixed tick rate (30/60/64/128/256 Hz ...). Physics is
 * defined per second and rounded to integer sub-pixels per tick, so the game plays
 * the same at every rate (60 Hz gives exactly the original constants). A real game
 * would fix one rate per simVersion instead of mutating module state.
 */
export function setTickRate(hz) {
  TICK_HZ = hz;
  TICK_MS = 1000 / hz;
  C.MOVE = px(180 / hz);
  C.PUSH = px(90 / hz);
  C.GRAVITY = px(1800 / hz / hz);
  C.JUMP = px(540 / hz);
  C.COYOTE_TICKS = Math.round((C.COYOTE_MS * hz) / 1000);
  C.BUFFER_TICKS = Math.round((C.BUFFER_MS * hz) / 1000);
  C.MAX_FALL = px(720 / hz);
}

// Level: floor, walls, a ledge 100 px above the floor (needs a stack or the crate).
export const LEVEL = {
  width: px(960),
  height: px(400),
  floorY: px(360),
  solids: [
    { id: STATIC_GROUND, x: px(-40), y: px(360), w: px(1040), h: px(40) }, // floor
    { id: STATIC_GROUND, x: px(-40), y: px(-400), w: px(40), h: px(800) }, // left wall
    { id: STATIC_GROUND, x: px(960), y: px(-400), w: px(40), h: px(800) }, // right wall
    { id: STATIC_GROUND, x: px(720), y: px(260), w: px(240), h: px(16) }, // goal ledge
  ],
  goal: { x: px(720), w: px(240), top: px(260) },
  spawnXs: [80, 130, 180, 230, 280, 330, 520, 570].map(px),
  crate: { id: 20, x: px(420), y: px(320) },
};

export function createState(playerIds, overrides = {}) {
  const bodies = playerIds.map((id) => ({
    id,
    kind: KIND.PLAYER,
    x: LEVEL.spawnXs[(id - 1) % LEVEL.spawnXs.length],
    y: LEVEL.floorY - C.PLAYER_H,
    w: C.PLAYER_W,
    h: C.PLAYER_H,
    vx: 0,
    vy: 0,
    grounded: false,
    ground: NO_GROUND,
    jumpHeld: false,
    coyote: 0, // ticks left in which a jump still works after leaving the ground
    jumpBuf: 0, // ticks left in which an early jump press is remembered
    ...(overrides[id] ?? {}),
  }));
  bodies.push({
    id: LEVEL.crate.id,
    kind: KIND.CRATE,
    x: LEVEL.crate.x,
    y: LEVEL.crate.y,
    w: C.CRATE_W,
    h: C.CRATE_H,
    vx: 0,
    vy: 0,
    grounded: false,
    ground: NO_GROUND,
    jumpHeld: false,
    coyote: 0,
    jumpBuf: 0,
    ...(overrides[LEVEL.crate.id] ?? {}),
  });
  bodies.sort((a, b) => a.id - b.id);
  return { tick: 0, bodies };
}

const overlapX = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x;
const overlapY = (a, b) => a.y < b.y + b.h && a.y + a.h > b.y;

/**
 * Advance one fixed tick.
 * @param state  {tick, bodies}
 * @param inputs {[playerId]: buttonBits}
 * @param opts   {only?: Set<id>} bodies outside `only` are kinematic: they keep
 *               their position and act as obstacles (used by "predict local only").
 */
export function step(state, inputs, opts = {}) {
  const only = opts.only ?? null;
  const sim = (b) => only === null || only.has(b.id);
  const bodies = state.bodies.map((b) => ({ ...b }));
  const solids = LEVEL.solids;
  const jumped = new Set();
  // Nobody can jump with a body standing on their head or falling onto it from close by
  // (the lower player of a stack stays put; a jump into a falling player is refused).
  const blockedAbove = (b) =>
    bodies.some(
      (o) =>
        o !== b &&
        overlapX(o, b) &&
        o.y + o.h <= b.y &&
        (o.y + o.h === b.y || (o.vy > 0 && !o.grounded && b.y - (o.y + o.h) <= C.FALL_BLOCK)),
    );

  // 1. Inputs -> intended velocity.
  for (const b of bodies) {
    if (!sim(b)) continue;
    if (b.kind === KIND.PLAYER) {
      const bits = inputs[b.id] ?? 0;
      const dir = (bits & BTN.RIGHT ? 1 : 0) - (bits & BTN.LEFT ? 1 : 0);
      b.vx = dir * C.MOVE;
      const jump = (bits & BTN.JUMP) !== 0;
      if (jump && !b.jumpHeld) b.jumpBuf = C.BUFFER_TICKS; // remember an early press
      b.jumpHeld = jump;
      if (b.jumpBuf > 0 && (b.grounded || b.coyote > 0) && !blockedAbove(b)) {
        b.vy = -C.JUMP;
        b.jumpBuf = 0;
        b.coyote = 0;
        jumped.add(b.id);
      } else if (b.jumpBuf > 0) b.jumpBuf--;
    } else {
      b.vx = 0;
    }
  }

  // 2. Co-op push: a crate moves only when enough players press into it, either
  //    touching it directly or pushing the player in front of them (a chain).
  const chains = new Map(); // crate id -> pushers, nearest first
  for (const c of bodies) {
    if (c.kind !== KIND.CRATE || !sim(c)) continue;
    for (const dir of [1, -1]) {
      const chain = [];
      let front = c;
      for (;;) {
        const next = bodies.find(
          (p) =>
            p.kind === KIND.PLAYER &&
            !chain.includes(p) &&
            overlapY(p, front) &&
            Math.sign(p.vx) === dir &&
            (dir > 0 ? p.x + p.w === front.x : p.x === front.x + front.w),
        );
        if (!next) break;
        chain.push(next);
        front = next;
      }
      if (chain.length >= C.CRATE_PUSHERS) {
        c.vx = dir * C.PUSH;
        for (const p of chain) if (sim(p)) p.vx = dir * C.PUSH;
        chains.set(c.id, chain.filter(sim));
        break;
      }
    }
  }

  // 3. Gravity.
  for (const b of bodies) if (sim(b)) b.vy = Math.min(b.vy + C.GRAVITY, C.MAX_FALL);

  // Lowest bodies first (crates before players at equal height, then id):
  // carriers move before their riders, so riders can inherit the motion.
  const order = bodies
    .slice()
    .sort((a, b) => b.y + b.h - (a.y + a.h) || b.kind - a.kind || a.id - b.id);

  // 4. Horizontal movement with carrying. A pushed crate moves first, then its
  //    pushers nearest-first, so the chain stays in contact.
  const carry = new Map();
  const movedX = new Set();
  const moveBodyX = (b) => {
    movedX.add(b.id);
    const dx = b.vx + (carry.get(b.id) ?? 0);
    if (dx === 0) return;
    const riders = bodies.filter(
      (r) => r !== b && r.kind === KIND.PLAYER && r.y + r.h === b.y && overlapX(r, b),
    );
    const before = b.x;
    moveX(b, dx, bodies, solids);
    const moved = b.x - before;
    if (moved !== 0) for (const r of riders) if (!carry.has(r.id)) carry.set(r.id, moved);
  };
  for (const b of order) {
    if (!sim(b) || movedX.has(b.id)) continue;
    moveBodyX(b);
    for (const p of chains.get(b.id) ?? []) if (!movedX.has(p.id)) moveBodyX(p);
  }

  // 5. Vertical movement: landing and head bumps. Bodies never lift each other: a
  //    rising player stopped by anything above loses its upward speed.
  //    A player standing on another body (touching its top, standing on it since last
  //    tick, not jumping now) is attached: it moves sideways (step 4) and down with its
  //    carrier, so a tower stays together even when its bottom falls off a ledge.
  //    Any gap (an own jump, walking off) detaches it.
  const byId = new Map(bodies.map((b) => [b.id, b]));
  const restOn = new Map();
  for (const b of bodies) {
    if (b.kind !== KIND.PLAYER || !b.grounded || jumped.has(b.id)) continue;
    const c = byId.get(b.ground);
    if (c && b.y + b.h === c.y && overlapX(b, c)) restOn.set(b.id, c);
  }
  const startY = new Map(bodies.map((b) => [b.id, b.y]));
  for (const b of order) {
    if (!sim(b)) continue;
    const c = restOn.get(b.id);
    if (c && c.y > startY.get(c.id)) {
      // The carrier went down: follow it exactly and share its speed.
      moveY(b, c.y - b.h - b.y, bodies, solids, false);
      if (b.ground === c.id) b.vy = c.vy;
    } else {
      moveY(b, b.vy, bodies, solids, b.kind === KIND.PLAYER);
    }
    if (b.kind === KIND.PLAYER) b.coyote = b.grounded ? C.COYOTE_TICKS : Math.max(0, b.coyote - 1);
  }

  // 6. Fell out of the world -> respawn.
  for (const b of bodies) {
    if (!sim(b) || b.y < LEVEL.height) continue;
    const spawn =
      b.kind === KIND.PLAYER
        ? { x: LEVEL.spawnXs[(b.id - 1) % LEVEL.spawnXs.length], y: LEVEL.floorY - b.h }
        : { x: LEVEL.crate.x, y: LEVEL.crate.y };
    Object.assign(b, spawn, { vx: 0, vy: 0, grounded: false, ground: NO_GROUND });
  }

  return { tick: state.tick + 1, bodies };
}

const overlaps = (a, o) => a.x < o.x + o.w && a.x + a.w > o.x && a.y < o.y + o.h && a.y + a.h > o.y;
/** Is the box free of solids and of every body except `self`? */
function free(box, self, bodies, solids) {
  for (const s of solids) if (overlaps(box, s)) return false;
  for (const o of bodies) if (o !== self && overlaps(box, o)) return false;
  return true;
}

function moveX(b, dx, bodies, solids, assist = true) {
  let nx = b.x + dx;
  let blocker = null;
  const test = (o) => {
    if (!overlapY(o, b)) return;
    if (dx > 0) {
      if (o.x >= b.x + b.w && nx + b.w > o.x) (nx = o.x - b.w), (blocker = o);
    } else if (o.x + o.w <= b.x && nx < o.x + o.w) {
      (nx = o.x + o.w), (blocker = o);
    }
  };
  for (const s of solids) test(s);
  for (const o of bodies) if (o !== b) test(o);
  // Assist: feet clipping the top corner of a ledge by a few px step up onto it.
  if (assist && blocker && b.kind === KIND.PLAYER) {
    const up = b.y + b.h - blocker.y;
    if (up > 0 && up <= C.CORNER && free({ x: b.x, y: blocker.y - b.h, w: b.w, h: b.h }, b, bodies, solids)) {
      b.y = blocker.y - b.h;
      return moveX(b, dx, bodies, solids, false);
    }
  }
  b.x = nx;
}

function moveY(b, dy, bodies, solids, assist) {
  if (dy < 0) {
    let ny = b.y + dy;
    const test = (o) => {
      if (overlapX(o, b) && o.y + o.h <= b.y && o.y + o.h > ny) ny = o.y + o.h;
    };
    for (const s of solids) test(s);
    for (const o of bodies) if (o !== b) test(o);
    if (ny !== b.y + dy && assist) {
      // Assist: a head clipping a corner by a few px slides around it.
      const hit = [...solids, ...bodies].filter((o) => o !== b && overlapX(o, b) && o.y + o.h === ny);
      let shift = 0;
      for (const o of hit) {
        const s = o.x + o.w / 2 < b.x + b.w / 2 ? o.x + o.w - b.x : o.x - (b.x + b.w);
        if (Math.abs(s) > C.CORNER || (shift !== 0 && Math.sign(s) !== Math.sign(shift))) shift = NaN;
        else if (Math.abs(s) > Math.abs(shift)) shift = s;
      }
      if (shift && free({ x: b.x + shift, y: b.y, w: b.w, h: b.h }, b, bodies, solids)) {
        b.x += shift;
        return moveY(b, dy, bodies, solids, false);
      }
    }
    if (ny !== b.y + dy) b.vy = 0;
    b.y = ny;
    b.grounded = false;
    b.ground = NO_GROUND;
  } else {
    let ny = b.y + dy;
    let ground = NO_GROUND;
    const test = (o) => {
      if (!overlapX(o, b) || o.y < b.y + b.h) return;
      if (ny + b.h > o.y) {
        ny = o.y - b.h;
        ground = o.id;
      } else if (ny + b.h === o.y && ground === NO_GROUND) {
        ground = o.id;
      }
    };
    for (const s of solids) test(s);
    for (const o of bodies) if (o !== b) test(o);
    if (ground !== NO_GROUND) b.vy = 0;
    b.y = ny;
    b.grounded = ground !== NO_GROUND;
    b.ground = ground;
    // Landing on a rising body ends its rise: a jump into someone falling is cut.
    const g = ground > STATIC_GROUND ? bodies.find((o) => o.id === ground) : null;
    if (g && g.vy < 0) g.vy = 0;
  }
}

/** Players standing on the goal ledge (view helper, not game rules). */
export function playersOnGoal(state) {
  const g = LEVEL.goal;
  return state.bodies.filter(
    (b) => b.kind === KIND.PLAYER && b.y + b.h === g.top && b.x + b.w > g.x && b.x < g.x + g.w,
  ).length;
}

/** FNV-1a hash of the full state, for determinism checks and desync detection. */
export function hashState(state) {
  let h = 0x811c9dc5;
  const mix = (n) => {
    h ^= n & 0xffff;
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= (n >>> 16) & 0xffff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  mix(state.tick);
  for (const b of state.bodies) {
    mix(b.id);
    mix(b.x);
    mix(b.y);
    mix(b.vx);
    mix(b.vy);
    mix(b.ground);
    mix((b.grounded ? 1 : 0) | (b.jumpHeld ? 2 : 0));
    mix(b.coyote | (b.jumpBuf << 8));
  }
  return h >>> 0;
}
