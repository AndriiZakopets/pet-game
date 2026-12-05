import { test } from 'node:test';
import assert from 'node:assert/strict';
import { step, createState, hashState, setTickRate, BTN, C, LEVEL, KIND, SUB } from '../src/sim.js';
import { encodeFull, decodeFull, encodeDelta, decodeDelta, sizesOf } from '../src/codec.js';
import { mulberry32 } from '../src/net.js';
import { makeBot } from '../src/room.js';

const IDS = [1, 2, 3, 4, 5, 6, 7, 8];

function run(seed, ticks) {
  const bots = IDS.map((id) => makeBot(seed * 100 + id));
  let s = createState(IDS);
  const states = [s];
  for (let t = 0; t < ticks; t++) {
    const inputs = Object.fromEntries(IDS.map((id, i) => [id, bots[i](t)]));
    s = step(s, inputs);
    states.push(s);
  }
  return states;
}

const deepFreeze = (o) => {
  Object.freeze(o);
  for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v);
  return o;
};

test('same inputs produce identical states (determinism)', () => {
  for (const seed of [1, 2, 3]) {
    const a = run(seed, 3000);
    const b = run(seed, 3000);
    assert.equal(hashState(a.at(-1)), hashState(b.at(-1)));
  }
});

test('step never mutates its input state', () => {
  const s = deepFreeze(createState(IDS));
  const next = step(s, { 1: BTN.RIGHT | BTN.JUMP, 2: BTN.LEFT });
  assert.notEqual(next, s);
  assert.equal(s.tick, 0);
});

test('invariant: bodies never overlap each other or solids', () => {
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  for (const seed of [4, 5, 6, 7]) {
    for (const s of run(seed, 2000)) {
      for (const a of s.bodies) {
        for (const solid of LEVEL.solids) assert.ok(!overlap(a, solid), `tick ${s.tick}: ${a.id} in solid`);
        for (const b of s.bodies) if (a !== b) assert.ok(!overlap(a, b), `tick ${s.tick}: ${a.id}/${b.id}`);
      }
    }
  }
});

test('a player standing on a walking player is carried along', () => {
  let s = createState([1, 2], { 1: { x: 100 * SUB, y: LEVEL.floorY - 2 * C.PLAYER_H } , 2: { x: 100 * SUB } });
  for (let i = 0; i < 5; i++) s = step(s, {}); // settle
  const p1 = s.bodies.find((b) => b.id === 1);
  assert.equal(p1.ground, 2);
  for (let i = 0; i < 30; i++) s = step(s, { 2: BTN.RIGHT });
  const [a, b] = [1, 2].map((id) => s.bodies.find((x) => x.id === id));
  assert.equal(a.x, b.x, 'rider moved with carrier');
  assert.equal(a.ground, 2);
});

const tower = (n) =>
  createState(
    Array.from({ length: n }, (_, i) => i + 1),
    Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, { x: 100 * SUB, y: LEVEL.floorY - (i + 1) * C.PLAYER_H }])),
  );
const settle = (s) => {
  for (let i = 0; i < 10; i++) s = step(s, {});
  return s;
};
const body = (s, id) => s.bodies.find((b) => b.id === id);

test('a tower walks with its bottom player', () => {
  for (const hz of [60, 128, 256]) {
    setTickRate(hz);
    let s = settle(tower(3));
    const x0 = [1, 2, 3].map((id) => body(s, id).x);
    for (let t = 0; t < hz / 2; t++) s = step(s, { 1: BTN.RIGHT });
    [1, 2, 3].forEach((id, k) => assert.equal(body(s, id).x - x0[k], 90 * SUB, `${hz} Hz: ${id} carried`));
  }
  setTickRate(60);
});

test('the bottom player cannot jump while someone stands on it; the rider can', () => {
  let s = settle(tower(2));
  const y1 = body(s, 1).y;
  for (let t = 0; t < 10; t++) s = step(s, { 1: t < 3 ? BTN.JUMP : 0 });
  assert.equal(body(s, 1).y, y1, 'carrier stayed down');
  assert.equal(body(s, 2).ground, 1, 'rider still on it');
  s = step(s, { 2: BTN.JUMP });
  for (let t = 0; t < 5; t++) s = step(s, {});
  assert.ok(body(s, 2).y < y1 - C.PLAYER_H - 10 * SUB, 'rider jumped');
});

test('no jump while a player falls onto your head from close by; a rising player is stopped, not lifting', () => {
  // P2 falls toward P1's head from 30 px above.
  let s = createState([1, 2], { 1: { x: 100 * SUB }, 2: { x: 100 * SUB, y: LEVEL.floorY - 2 * C.PLAYER_H - 30 * SUB, vy: 2 * SUB } });
  s = step(s, {});
  s = step(s, { 1: BTN.JUMP });
  assert.ok(body(s, 1).grounded && body(s, 1).vy === 0, 'jump refused');
  // P1 jumps first, P2 falls from far above: P1's jump is cut on contact and P2 is not lifted.
  s = createState([1, 2], { 1: { x: 100 * SUB }, 2: { x: 100 * SUB, y: LEVEL.floorY - 2 * C.PLAYER_H - 150 * SUB } });
  s = step(s, {});
  s = step(s, { 1: BTN.JUMP });
  let contact = false;
  for (let t = 0; t < 60 && !contact; t++) {
    s = step(s, { 1: BTN.JUMP });
    if (body(s, 2).y + C.PLAYER_H === body(s, 1).y) {
      contact = true;
      assert.ok(body(s, 1).vy >= 0, 'P1 stopped rising');
      assert.ok(body(s, 2).vy >= 0, 'P2 was not thrown up');
    }
  }
  assert.ok(contact, 'they met');
});

test('a tower stays glued when the bottom player walks off a ledge and falls sideways', () => {
  for (const hz of [60, 128, 256]) {
    setTickRate(hz);
    const top = LEVEL.goal.top;
    let s = createState([1, 2], { 1: { x: 730 * SUB, y: top - C.PLAYER_H }, 2: { x: 734 * SUB, y: top - 2 * C.PLAYER_H } });
    s = settle(s);
    const dx = body(s, 2).x - body(s, 1).x;
    let fell = false;
    for (let t = 0; t < hz; t++) {
      s = step(s, { 1: BTN.LEFT });
      const [a, b] = [body(s, 1), body(s, 2)];
      if (!a.grounded) fell = true;
      assert.equal(b.y + C.PLAYER_H, a.y, `${hz} Hz tick ${t}: rider on carrier`);
      assert.equal(b.x - a.x, dx, `${hz} Hz tick ${t}: rider does not slide`);
    }
    assert.ok(fell && body(s, 1).y === LEVEL.floorY - C.PLAYER_H, `${hz} Hz: carrier fell to the floor`);
  }
  setTickRate(60);
});

test('assist: coyote time — a jump still works shortly after walking off an edge', () => {
  for (const hz of [60, 128, 256]) {
    setTickRate(hz);
    const top = LEVEL.goal.top;
    const jumpAfter = (ms) => {
      let s = settle(createState([1], { 1: { x: 722 * SUB, y: top - C.PLAYER_H } }));
      let at = 0;
      for (let t = 0; t < hz; t++) {
        s = step(s, { 1: BTN.LEFT | (at && t === at ? BTN.JUMP : 0) });
        if (!at && !body(s, 1).grounded) at = t + Math.max(1, Math.round((ms * hz) / 1000));
        if (at && t === at) return body(s, 1).vy < 0;
      }
      return false;
    };
    assert.ok(jumpAfter(40), `${hz} Hz: 40 ms after the edge`);
    assert.ok(!jumpAfter(200), `${hz} Hz: not 200 ms after`);
  }
  setTickRate(60);
});

test('assist: jump buffer — a jump pressed shortly before landing happens on landing', () => {
  for (const hz of [60, 128, 256]) {
    setTickRate(hz);
    const start = () => createState([1], { 1: { x: 100 * SUB, y: LEVEL.floorY - C.PLAYER_H - 60 * SUB } });
    let land = 0;
    for (let p = step(start(), {}); !body(p, 1).grounded; land++) p = step(p, {});
    const tryPress = (msBefore) => {
      let s = start();
      const pressAt = land - Math.round((msBefore * hz) / 1000);
      let jumped = false;
      for (let t = 0; t < land + 4; t++) {
        s = step(s, { 1: t === pressAt ? BTN.JUMP : 0 }); // a short tap, released at once
        if (t > pressAt + 1 && body(s, 1).vy < 0) jumped = true;
      }
      return jumped;
    };
    assert.ok(tryPress(60), `${hz} Hz: pressed 60 ms early`);
    assert.ok(!tryPress(250), `${hz} Hz: not 250 ms early`);
  }
  setTickRate(60);
});

test('assist: corner correction — a head clipping a ledge corner slides past, feet clipping a ledge top step up', () => {
  const g = LEVEL.goal;
  const ledgeBottom = g.top + 16 * SUB;
  // Head: rising under the ledge's left corner, overlapping it by 4 px.
  let s = createState([1], { 1: { x: g.x - C.PLAYER_W + 4 * SUB, y: ledgeBottom + 2 * SUB, vy: -6 * SUB } });
  s = step(s, {});
  assert.ok(body(s, 1).x + C.PLAYER_W <= g.x && body(s, 1).y < ledgeBottom, 'slid left of the ledge and kept rising');
  // Overlapping by 10 px is not a corner: the head bumps.
  s = createState([1], { 1: { x: g.x - C.PLAYER_W + 10 * SUB, y: ledgeBottom + 2 * SUB, vy: -6 * SUB } });
  s = step(s, {});
  assert.equal(body(s, 1).y, ledgeBottom, 'bumped');
  // Feet: moving right into the ledge with the feet 3 px below its top.
  s = createState([1], { 1: { x: g.x - C.PLAYER_W - 2 * SUB, y: g.top - C.PLAYER_H + 3 * SUB } });
  s = step(s, { 1: BTN.RIGHT });
  assert.ok(body(s, 1).x + C.PLAYER_W > g.x && body(s, 1).y + C.PLAYER_H === g.top, 'stepped up onto the ledge');
  // 10 px below the top: blocked.
  s = createState([1], { 1: { x: g.x - C.PLAYER_W - 2 * SUB, y: g.top - C.PLAYER_H + 10 * SUB } });
  s = step(s, { 1: BTN.RIGHT });
  assert.equal(body(s, 1).x + C.PLAYER_W, g.x, 'blocked');
});

test('a gap detaches: a rider in the air is not carried', () => {
  let s = settle(tower(2));
  s = step(s, { 2: BTN.JUMP });
  const x2 = body(s, 2).x;
  for (let t = 0; t < 5; t++) s = step(s, { 1: BTN.RIGHT });
  assert.equal(body(s, 2).x, x2, 'rider in the air stays where it jumped');
});

test('one player cannot reach the ledge, a stack can', () => {
  const apex = (C.JUMP * C.JUMP) / (2 * C.GRAVITY) / SUB;
  const ledgeHeight = (LEVEL.floorY - LEVEL.goal.top) / SUB;
  assert.ok(apex < ledgeHeight);
  assert.ok(apex + C.PLAYER_H / SUB > ledgeHeight);
});

test('the crate needs two pushers', () => {
  const crate = LEVEL.crate;
  const left = crate.x - C.PLAYER_W;
  let one = createState([1], { 1: { x: left } });
  for (let i = 0; i < 60; i++) one = step(one, { 1: BTN.RIGHT });
  assert.equal(one.bodies.find((b) => b.kind === KIND.CRATE).x, crate.x);

  // Two players in a row: the back one pushes the front one into the crate.
  let pair = createState([1, 2], { 1: { x: left }, 2: { x: left - C.PLAYER_W } });
  for (let i = 0; i < 5; i++) pair = step(pair, {});
  for (let i = 0; i < 60; i++) pair = step(pair, { 1: BTN.RIGHT, 2: BTN.RIGHT });
  const [p1, p2] = [1, 2].map((id) => pair.bodies.find((b) => b.id === id));
  assert.equal(p1.x + p1.w, pair.bodies.find((b) => b.kind === KIND.CRATE).x, 'front pusher stays in contact');
  assert.equal(p2.x + p2.w, p1.x, 'back pusher stays in contact');
  assert.ok(pair.bodies.find((b) => b.kind === KIND.CRATE).x > crate.x);
});

test('codec: full and delta round-trip exactly', () => {
  const rng = mulberry32(9);
  const states = run(11, 600);
  const sizes = sizesOf(states[0].bodies);
  let prev = null;
  for (const s of states) {
    const ack = Object.fromEntries(IDS.map((id) => [id, s.tick * 2 + id]));
    const bits = Object.fromEntries(IDS.map((id) => [id, Math.floor(rng() * 8)]));
    const msg = { tick: s.tick, bodies: s.bodies, ack, bits };
    const full = decodeFull(encodeFull(msg), sizes);
    assert.deepEqual(full, msg);
    if (prev) assert.deepEqual(decodeDelta(prev, encodeDelta(prev, msg)), msg);
    prev = msg;
  }
});

test('the game plays the same at every tick rate (60–256 Hz)', () => {
  const ledgeHeight = (LEVEL.floorY - LEVEL.goal.top) / SUB;
  try {
    for (const hz of [60, 64, 128, 256]) {
      setTickRate(hz);
      // Walk right for one second: 180 px.
      let s = createState([1], { 1: { x: 100 * SUB } });
      for (let i = 0; i < hz; i++) s = step(s, { 1: BTN.RIGHT });
      const walked = (s.bodies[0].x - 100 * SUB) / SUB;
      assert.ok(Math.abs(walked - 180) <= 2, `${hz} Hz walked ${walked} px`);
      // Jump: the apex stays below the ledge alone and above it from a friend's head.
      s = createState([1], { 1: { x: 100 * SUB } });
      for (let i = 0; i < 5; i++) s = step(s, {}); // settle on the floor
      const floor = s.bodies[0].y;
      s = step(s, { 1: BTN.JUMP });
      let top = floor;
      for (let i = 0; i < hz; i++) {
        s = step(s, {});
        top = Math.min(top, s.bodies[0].y);
      }
      const apex = (floor - top) / SUB;
      assert.ok(apex > 75 && apex < 85, `${hz} Hz apex ${apex} px`);
      assert.ok(apex < ledgeHeight && apex + C.PLAYER_H / SUB > ledgeHeight, `${hz} Hz ledge rule`);
    }
  } finally {
    setTickRate(60);
  }
});
