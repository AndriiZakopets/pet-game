#!/usr/bin/env node
// Fake gh for apply.test.mjs. State lives in the JSON file named by
// FAKE_GH_STATE; every call is appended to state.calls.
// FAKE_GH_FAIL_CREATE_AT=n: the n-th `issue create` creates the issue, then exits 1
//   (an interrupted run after the write).
// FAKE_GH_RATE_LIMIT_ONCE=<prefix>: the first call whose args start with prefix
//   fails with a secondary rate limit message and changes nothing.

import fs from 'node:fs';

const file = process.env.FAKE_GH_STATE;
const s = JSON.parse(fs.readFileSync(file, 'utf8'));
s.calls ??= []; s.labels ??= []; s.milestones ??= []; s.issues ??= []; s.projects ??= []; s.counters ??= {};
const a = process.argv.slice(2);
const line = a.join(' ');
const val = (f) => (a.includes(f) ? a[a.indexOf(f) + 1] : undefined);
const save = () => fs.writeFileSync(file, JSON.stringify(s, null, 2));
const out = (x) => { process.stdout.write(typeof x === 'string' ? x : JSON.stringify(x)); };
const issue = (n) => s.issues.find((i) => i.number === Number(n));
const list = (v) => (v ? v.split(',').filter(Boolean) : []);

s.calls.push(line);
const rl = process.env.FAKE_GH_RATE_LIMIT_ONCE;
if (rl && line.startsWith(rl) && !s.counters.rateLimited) {
  s.counters.rateLimited = 1; save();
  process.stderr.write('HTTP 403: You have exceeded a secondary rate limit\n');
  process.exit(1);
}

const [c1, c2] = a;
let exit = 0;
if (c1 === 'auth') out("Token scopes: 'project', 'repo'\n");
else if (c1 === 'label' && c2 === 'list') out(s.labels.map((name) => ({ name })));
else if (c1 === 'label' && c2 === 'edit') s.labels[s.labels.indexOf(a[2])] = val('--name');
else if (c1 === 'label' && c2 === 'create') s.labels.push(a[2]);
else if (c1 === 'label' && c2 === 'delete') s.labels = s.labels.filter((l) => l !== a[2]);
else if (c1 === 'api' && a[1] === 'graphql') {
  const q = a.find((x) => x.startsWith('query=')).slice(6);
  const id = a.find((x) => x.startsWith('id='))?.slice(3);
  const p = s.projects[0];
  if (q.includes('issueTypes')) out({ data: { repository: { issueTypes: { nodes: ['Task', 'Bug', 'Feature', 'Epic'].map((name) => ({ name })) } } } });
  else if (q.includes('createProjectV2View')) {
    const v = { id: `V${p.views.length + 1}`, name: /name:"([^"]+)"/.exec(q)[1], layout: /layout:(\w+)/.exec(q)[1], filter: null };
    p.views.push(v); out({ data: { createProjectV2View: { projectV2View: { id: v.id } } } });
  } else if (q.includes('updateProjectV2View')) {
    const v = p.views.find((x) => x.id === id);
    const name = /name:"([^"]+)"/.exec(q); const layout = /layout:(\w+)/.exec(q); const filter = /filter:"([^"]*)"/.exec(q);
    if (name) v.name = name[1]; if (layout) v.layout = layout[1]; if (filter) v.filter = filter[1];
    out({ data: { updateProjectV2View: { projectV2View: { id } } } });
  } else if (q.includes('views(first')) out({ data: { node: { views: { nodes: p.views }, fields: { nodes: ['Title', 'Assignees', 'Status', 'Linked pull requests'].map((name, i) => ({ id: `F${i}`, name })) } } } });
  else out({ data: {} });
} else if (c1 === 'api' && a.includes('POST')) s.milestones.push(a.find((x) => x.startsWith('title=')).slice(6));
else if (c1 === 'api') out(s.milestones.map((title) => ({ title })));
else if (c1 === 'issue' && c2 === 'list') out(s.issues.map((i) => ({ number: i.number, body: i.body })));
else if (c1 === 'issue' && c2 === 'create') {
  const number = 100 + s.issues.length;
  s.issues.push({ number, title: val('--title'), body: fs.readFileSync(val('--body-file'), 'utf8'), type: val('--type') ?? null,
    parent: val('--parent') ? Number(val('--parent')) : null, milestone: val('--milestone') ?? null, labels: list(val('--label')), blockedBy: [] });
  s.counters.create = (s.counters.create ?? 0) + 1;
  if (Number(process.env.FAKE_GH_FAIL_CREATE_AT) === s.counters.create) { process.stderr.write('network error\n'); exit = 1; }
  else out(`https://github.com/o/r/issues/${number}\n`);
} else if (c1 === 'issue' && c2 === 'view') {
  const i = issue(a[2]);
  out({ issueType: i.type ? { name: i.type } : null, parent: i.parent ? { number: i.parent } : null, milestone: i.milestone ? { title: i.milestone } : null,
    labels: i.labels.map((name) => ({ name })), blockedBy: i.blockedBy.map((number) => ({ number })) });
} else if (c1 === 'issue' && c2 === 'edit') {
  const i = issue(a[2]);
  if (val('--type')) i.type = val('--type');
  if (val('--parent')) i.parent = Number(val('--parent'));
  if (val('--milestone')) i.milestone = val('--milestone');
  if (val('--add-label')) i.labels.push(...list(val('--add-label')));
  if (val('--body-file')) i.body = fs.readFileSync(val('--body-file'), 'utf8');
  if (val('--add-blocked-by')) i.blockedBy.push(...list(val('--add-blocked-by')).map(Number));
} else if (c1 === 'project' && c2 === 'list') out({ projects: s.projects.map(({ number, id, title }) => ({ number, id, title })) });
else if (c1 === 'project' && c2 === 'create') {
  const p = { number: 1, id: 'P1', title: val('--title'), items: [], linked: null, views: [{ id: 'V0', name: 'View 1', layout: 'TABLE_LAYOUT', filter: null }] };
  s.projects.push(p); out({ number: 1, id: 'P1' });
} else if (c1 === 'project' && c2 === 'link') s.projects[0].linked = val('--repo');
else if (c1 === 'project' && c2 === 'item-add') s.projects[0].items.push(val('--url'));
else { process.stderr.write(`fake gh: unknown command ${line}\n`); exit = 2; }
save();
process.exit(exit);
