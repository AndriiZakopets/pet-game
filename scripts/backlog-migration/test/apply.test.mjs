// node --test scripts/backlog-migration/test/apply.test.mjs
// Runs `migrate.mjs --apply` against test/fake-gh.mjs (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIGRATE = path.join(HERE, '..', 'migrate.mjs');
const FAKE = path.join(HERE, 'fake-gh.mjs');

const issue = (key, extra) => ({ key, kind: 'task', title: key, type: 'Task', parent: 'epic:x', milestone: 'A', priority: 'p1',
  labels: ['priority:p1'], blockedBy: [], blocking: [], body: `about ${key}\n\n<!-- backlog-migration: ${key} -->`, ...extra });
const PLAN = {
  snapshot: { sha: 'abc' },
  checks: [{ name: 'ok', ok: true }],
  labels: {
    rename: [{ from: 'accessibility', to: 'a11y', color: 'f143ab', description: 'a11y' }, { from: 'documentation', to: 'docs', color: '0075ca', description: 'docs' }],
    delete: ['bug'], keep: ['question'],
    create: [{ name: 'priority:p1', color: 'd93f0b', description: 'p1' }, { name: 'ci', color: '006b75', description: 'ci' }],
  },
  milestones: [{ title: 'A', description: 'a' }, { title: 'B', description: 'b' }],
  issues: [
    { key: 'epic:x', kind: 'epic', title: 'Epic X', type: 'Epic', parent: null, milestone: null, priority: null, labels: [], blockedBy: [], blocking: [], body: '<!-- backlog-migration: epic:x -->' },
    issue('task-1'),
    issue('task-2', { type: 'Feature', labels: ['priority:p1', 'ci'] }),
    issue('task-3', { blockedBy: ['task-1', 'task-2'], body: 'after {{issue:task-1}} and {{issue:task-2}}\n\n<!-- backlog-migration: task-3 -->' }),
  ],
  project: { title: 'pet-game', views: [
    { name: 'Board', layout: 'BOARD_LAYOUT', ui: '' },
    { name: 'By epic', layout: 'TABLE_LAYOUT', ui: '' },
    { name: 'In flight', layout: 'TABLE_LAYOUT', fields: ['Title', 'Assignees'], filter: 'is:open assignee:*', ui: '' },
  ] },
};

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-apply-'));
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(PLAN));
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ labels: ['accessibility', 'bug', 'question'] })); // no `documentation`
  const run = (env = {}) => spawnSync(process.execPath, [MIGRATE, '--apply', '--allow-stale', '--plan', path.join(dir, 'plan.json'), '--mapping', path.join(dir, 'mapping.json')], {
    encoding: 'utf8',
    env: { ...process.env, GH: FAKE, FAKE_GH_STATE: path.join(dir, 'state.json'), BACKLOG_MIGRATION_OWNER: 'o', BACKLOG_MIGRATION_REPO: 'r',
      BACKLOG_MIGRATION_PACE_MS: '0', BACKLOG_MIGRATION_RETRY_MS: '0', ...env },
  });
  const state = () => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
  return { run, state };
}

const firstIndex = (calls, prefix) => calls.findIndex((c) => c.startsWith(prefix));

test('full apply: order, labels, metadata, bodies, edges, project', () => {
  const { run, state } = setup();
  const r = run();
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const s = state();
  const order = ['label edit', 'label delete', 'label create priority', 'api -X POST', 'issue create', 'issue view', 'issue edit 101 -R o/r --type', 'issue edit 103 -R o/r --body-file', 'issue edit 103 -R o/r --add-blocked-by', 'project create', 'project link', 'project item-add'];
  const idx = order.map((p) => firstIndex(s.calls, p));
  assert.ok(idx.every((i) => i >= 0), `missing: ${order.filter((_, k) => idx[k] < 0)}`);
  assert.deepEqual([...idx].sort((x, y) => x - y), idx, 'steps out of order');
  // Every repository command names the repository.
  for (const c of s.calls.filter((c) => /^(label|issue) /.test(c))) assert.match(c, / -R o\/r/);
  // Labels: rename, create the missing rename target, delete, create.
  assert.deepEqual(s.labels.sort(), ['a11y', 'ci', 'docs', 'priority:p1', 'question']);
  assert.ok(s.calls.some((c) => c.startsWith('label create docs')));
  // Issues: one each, with type, parent, milestone, labels; body rewritten.
  assert.equal(s.issues.length, 4);
  const [epic, t1, t2, t3] = s.issues;
  assert.equal(epic.type, 'Epic'); assert.equal(epic.parent, null);
  for (const i of [t1, t2, t3]) { assert.equal(i.parent, epic.number); assert.equal(i.milestone, 'A'); }
  assert.equal(t2.type, 'Feature'); assert.deepEqual(t2.labels, ['priority:p1', 'ci']);
  assert.match(t3.body, new RegExp(`after #${t1.number} and #${t2.number}`));
  // Blocked-by: one call with both blockers.
  assert.equal(s.calls.filter((c) => c.includes('--add-blocked-by')).length, 1);
  assert.deepEqual(t3.blockedBy, [t1.number, t2.number]);
  // Project: items, default view renamed, filter set.
  const p = s.projects[0];
  assert.equal(p.linked, 'o/r'); assert.equal(p.items.length, 4);
  assert.deepEqual(p.views.map((v) => v.name), ['Board', 'By epic', 'In flight']);
  assert.equal(p.views[0].layout, 'BOARD_LAYOUT');
  assert.equal(p.views.find((v) => v.name === 'In flight').filter, 'is:open assignee:*');
  // A second run makes no write.
  const before = state().calls.length;
  assert.equal(run().status, 0);
  const again = state().calls.slice(before);
  assert.ok(!again.some((c) => /^(label (edit|create|delete)|issue (create|edit)|project (create|link|item-add))|POST|Mutation|mutation/.test(c)), again.join('\n'));
});

test('resume after a failure inside issue creation: no duplicate, metadata repaired', () => {
  const { run, state } = setup();
  const r1 = run({ FAKE_GH_FAIL_CREATE_AT: '2' });
  assert.equal(r1.status, 1);
  assert.equal(state().issues.length, 2); // second issue exists but was never recorded
  assert.equal(state().issues[1].type, null);
  const r2 = run();
  assert.equal(r2.status, 0, r2.stderr + r2.stdout);
  const s = state();
  assert.equal(s.issues.length, 4);
  assert.match(r2.stdout, /found task-1 as #101/);
  assert.equal(s.issues[1].type, 'Task');
  assert.equal(s.issues[1].parent, s.issues[0].number);
});

test('a secondary rate limit is waited out and retried', () => {
  const { run, state } = setup();
  const r = run({ FAKE_GH_RATE_LIMIT_ONCE: 'label create priority:p1' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stderr, /rate limited/);
  assert.ok(state().labels.includes('priority:p1'));
});
