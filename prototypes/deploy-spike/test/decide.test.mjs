import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimed, decideJoin, drainTarget, handingOff, newRecord, seqGap } from '../src/decide.mjs';

const me = { build: '2', instance: 'i2', hostUrl: 'https://b-2' };
const rec = newRecord({ code: 'ABCDE', lineage: 'spike', pool: 'standard', me: { build: '1', instance: 'i1', hostUrl: 'https://b-1' }, now: 0 });

test('no record or a closed room: no-room', () => {
  assert.deepEqual(decideJoin(null, me), { action: 'no-room' });
  assert.deepEqual(decideJoin({ ...rec, state: 'closed' }, me), { action: 'no-room' });
});

test('a room on another build: migrate there', () => {
  assert.deepEqual(decideJoin(rec, me), { action: 'migrate', hostUrl: 'https://b-1' });
});

test('a pending hand-off to this build: claim it with the next epoch', () => {
  const h = handingOff(rec, { seq: 50 }, { build: '2', hostUrl: 'https://b-2' });
  assert.deepEqual(decideJoin(h, me), { action: 'claim', epoch: 2, snapshot: { seq: 50 } });
  const c = claimed(h, decideJoin(h, me), me);
  assert.equal(c.handoff, null);
  assert.equal(c.epoch, 2);
  assert.deepEqual(c.location, { build: '2', hostUrl: 'https://b-2', instance: 'i2' });
  assert.deepEqual(c.snapshot, { seq: 50 });
});

test('a hand-off to another build: retry (the source is mid hand-off)', () => {
  const h = handingOff(rec, { seq: 50 }, { build: '3', hostUrl: 'https://b-3' });
  assert.equal(decideJoin(h, me).action, 'retry');
});

test('same build, another instance: retry (second instance); own instance: recover', () => {
  const onMine = { ...rec, location: { build: '2', hostUrl: 'https://b-2', instance: 'other' } };
  assert.deepEqual(decideJoin(onMine, me), { action: 'retry', holder: 'other' });
  const own = { ...rec, location: { build: '2', hostUrl: 'https://b-2', instance: 'i2' } };
  assert.equal(decideJoin(own, me).action, 'claim');
});

test('drain target from the manifest', () => {
  const m = { entries: { standard: { build: '2', hostUrl: 'https://b-2' }, realtime: { build: '7' } } };
  assert.equal(drainTarget(m, 'standard', '2'), null);
  assert.deepEqual(drainTarget(m, 'standard', '1'), { build: '2', hostUrl: 'https://b-2' });
  assert.equal(drainTarget(null, 'standard', '1'), null);
  assert.equal(drainTarget({ entries: {} }, 'realtime', '1'), null);
});

test('seq gap', () => {
  assert.equal(seqGap(null, 10), 0);
  assert.equal(seqGap(10, 11), 0);
  assert.equal(seqGap(10, 15), 4);
  assert.equal(seqGap(10, 10), 0);
});
