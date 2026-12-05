import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, loadConfig, envName } from '../src/config.js';

test('defaults without env', () => {
  assert.deepEqual(loadConfig({}), { ...DEFAULTS });
});

test('NETCODE_* variables override, numbers stay numbers, strings stay strings', () => {
  const c = loadConfig({ NETCODE_TICK_HZ: '128', NETCODE_SNAPSHOT_EVERY: '2', NETCODE_SMOOTH_BUFFER: '3', NETCODE_INPUT_DELAY: 'min+1', NETCODE_STUN_URL: '' });
  assert.equal(c.tickHz, 128);
  assert.equal(c.snapshotEvery, 2);
  assert.equal(c.smoothBuffer, 3);
  assert.equal(c.inputDelay, 'min+1');
  assert.equal(c.stunUrl, DEFAULTS.stunUrl, 'empty value keeps the default');
});

test('a non-number for a numeric setting is an error', () => {
  assert.throws(() => loadConfig({ NETCODE_TICK_HZ: 'fast' }), /NETCODE_TICK_HZ/);
});

test('env names are SNAKE_CASE', () => {
  assert.equal(envName('delayCapMs'), 'NETCODE_DELAY_CAP_MS');
});
