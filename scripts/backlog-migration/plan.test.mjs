// node --test scripts/backlog-migration/plan.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter, parseRoadmap, rewriteBody, finalizeBody } from './plan.mjs';

const B = 'https://github.com/AndriiZakopets/pet-game/blob/main/';
const ctx = {
  sourcePath: 'backlog/tasks/task-27-docs-ci.md',
  open: new Map([['task-12', 'backlog/tasks/task-12-walking-skeleton.md'], ['task-22', 'backlog/tasks/task-22-secret-scanning.md'], ['task-106', 'backlog/tasks/task-106-x.md'], ['task-100', 'backlog/tasks/task-100-x.md']]),
  completed: new Map([['task-11', 'backlog/completed/task-11-ai-rules-standards.md']]),
  repoPaths: new Set(['docs/adr/0008-code-hosting-ci.md', 'backlog/completed/task-11-ai-rules-standards.md', 'prototypes/netcode/README.md']),
};
const rw = (s) => rewriteBody(s, ctx);

test('frontmatter lists and body', () => {
  const { fm, body } = parseFrontmatter('---\nid: task-1\nlabels: [a, b]\ndependencies: []\n---\n\n## Goal\nX\n');
  assert.deepEqual(fm.labels, ['a', 'b']);
  assert.deepEqual(fm.dependencies, []);
  assert.equal(body, '## Goal\nX');
});

test('open-task mentions become placeholders, completed ones links', () => {
  assert.equal(rw('waits for task-12 and task-11.').text, `waits for {{issue:task-12}} and [task-11](${B}backlog/completed/task-11-ai-rules-standards.md).`);
});

test('ranges become explicit lists', () => {
  const open = new Map([...ctx.open, ...[101, 102, 103, 104, 105].map((n) => [`task-${n}`, 'x'])]);
  const want = [100, 101, 102, 103, 104, 105, 106].map((n) => `{{issue:task-${n}}}`).join(', ');
  assert.equal(rewriteBody('task-100…106 wait', { ...ctx, open }).text, `${want} wait`);
});

test('paths, slugs and code are left alone', () => {
  for (const s of ['`task-12`', 'backlog/tasks/task-12-walking-skeleton.md', 'see task-12-walking-skeleton', '```\ntask-12\n```']) assert.equal(rw(s).text, s);
});

test('relative links become absolute; links to open tasks become references', () => {
  assert.equal(rw('[ADR](../../docs/adr/0008-code-hosting-ci.md#ci)').text, `[ADR](${B}docs/adr/0008-code-hosting-ci.md#ci)`);
  assert.equal(rw('[task-12](task-12-walking-skeleton.md)').text, '{{issue:task-12}}');
  assert.equal(rw('[the skeleton](task-12-walking-skeleton.md)').text, 'the skeleton ({{issue:task-12}})');
  assert.equal(rw('[spike](../../prototypes/netcode/)').text, `[spike](${B}prototypes/netcode/)`);
  assert.equal(rw('[web](https://example.com)').text, '[web](https://example.com)');
});

test('broken links and unknown tasks warn', () => {
  assert.match(rw('[x](../../nope.md)').warnings[0], /broken link/);
  assert.match(rw('task-999').warnings[0], /unknown task-999/);
});

test('finalizeBody maps known keys to #N, unknown to the task id', () => {
  assert.equal(finalizeBody('{{issue:task-12}} {{issue:task-22}}', { 'task-12': 31 }), '#31 task-22');
});

test('roadmap: task column only, C/D/F milestones with delivers', () => {
  const r = parseRoadmap([
    '## Phase A — Foundation', '| Step | Topic | Task | Status |', '|---|---|---|---|',
    '| A6 | AI | [task-6](../backlog/completed/task-6-x.md) | Done; trial [task-108](../backlog/tasks/task-108-x.md) |',
    '| A1c | Exp | [task-15](../backlog/tasks/task-15-x.md) | To Do |',
    '### A12+ Repository readiness', '| A12 | x | [task-21](../backlog/tasks/task-21-x.md) | To Do |',
    '## Phase B — Bootstrap', '[Task-12](../backlog/tasks/task-12-x.md).', '| [task-100](../backlog/tasks/task-100-x.md) | lint |',
    '## Phase C — Platform core', '| Milestone | Delivers | Tasks | Depends on | Status |',
    '| C1 | Shell | [task-40](../backlog/tasks/task-40-x.md) | task-12 | To Do |',
  ].join('\n'));
  assert.deepEqual(r.taskMilestone, { 'task-15': 'A', 'task-21': 'A12+', 'task-12': 'B', 'task-100': 'B', 'task-40': 'C1' });
  assert.deepEqual(r.delivers, { C1: 'Shell' });
});
