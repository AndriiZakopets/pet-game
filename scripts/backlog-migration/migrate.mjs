#!/usr/bin/env node
// task-107 backlog migration: imperative shell around plan.mjs.
//
//   node scripts/backlog-migration/migrate.mjs [--dry-run] [--snapshot <rev>]
//       Reads backlog/ and docs/ROADMAP.md from the snapshot commit (default
//       origin/main) with git only, writes plan.md and plan.json next to this
//       file. Makes no API call. Exits 1 when a check fails.
//
//   node scripts/backlog-migration/migrate.mjs --apply [--allow-stale]
//       Executes the committed plan.json (task-107 step 4) with gh. Only after
//       the owner has approved the plan. Idempotent and resumable: every
//       created object is written to mapping.json at once, and existing issues
//       are found again by their hidden marker. About one write per second.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlan, renderMarkdown, finalizeBody, MARKER_RE } from './plan.mjs';
import { OWNER, REPO } from './config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const GH = process.env.GH ?? 'gh';
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });

// ── Dry run ──────────────────────────────────────────────────────────────

function dryRun() {
  const rev = opt('--snapshot', 'origin/main');
  const sha = git('rev-parse', `${rev}^{commit}`).trim();
  const repoPaths = new Set(git('ls-tree', '-r', '--name-only', sha).split('\n').filter(Boolean));
  const files = {};
  for (const p of repoPaths) if (/^backlog\/(tasks|completed)\/.+\.md$/.test(p)) files[p] = git('show', `${sha}:${p}`);
  const roadmap = git('show', `${sha}:docs/ROADMAP.md`);
  const plan = buildPlan({ sha, files, roadmap, repoPaths });
  fs.writeFileSync(path.join(HERE, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
  fs.writeFileSync(path.join(HERE, 'plan.md'), renderMarkdown(plan));
  const failed = plan.checks.filter((c) => !c.ok);
  console.log(`snapshot ${sha}: ${plan.issues.length} issues, ${plan.edges.original.length + plan.edges.added.length} edges, ${plan.warnings.length} warnings`);
  for (const c of failed) console.error(`CHECK FAILED: ${c.name}${c.detail ? ` — ${c.detail}` : ''}`);
  console.log('wrote plan.md and plan.json');
  process.exit(failed.length ? 1 : 0);
}

// ── Apply ────────────────────────────────────────────────────────────────

const MAPPING = path.join(HERE, 'mapping.json');
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
let lastWrite = 0;

function gh(a, { write = false, input } = {}) {
  if (write) {
    const wait = lastWrite + 1100 - Date.now();
    if (wait > 0) sleep(wait);
    lastWrite = Date.now();
    console.log(`  gh ${a.map((x) => (/\s/.test(x) ? JSON.stringify(x) : x)).join(' ')}`);
  }
  return execFileSync(GH, a, { cwd: ROOT, encoding: 'utf8', input, maxBuffer: 64 << 20, stdio: ['pipe', 'pipe', 'inherit'] });
}
const ghJson = (a) => JSON.parse(gh(a));
const graphql = (query, vars = {}, write = false) =>
  JSON.parse(gh(['api', 'graphql', '-f', `query=${query}`, ...Object.entries(vars).flatMap(([k, v]) => ['-F', `${k}=${v}`])], { write }));

function loadMapping() {
  return fs.existsSync(MAPPING) ? JSON.parse(fs.readFileSync(MAPPING, 'utf8')) : { issues: {}, done: {} };
}
function saveMapping(m) { fs.writeFileSync(MAPPING, JSON.stringify(m, null, 2) + '\n'); }

function withBodyFile(text, fn) {
  const f = path.join(os.tmpdir(), `backlog-migration-${process.pid}.md`);
  fs.writeFileSync(f, text);
  try { return fn(f); } finally { fs.rmSync(f, { force: true }); }
}

function preflight(plan) {
  const r = spawnSync(GH, ['auth', 'status'], { encoding: 'utf8' });
  const status = `${r.stdout}${r.stderr}`;
  if (!/'project'/.test(status)) throw new Error('gh token lacks the project scope (gh auth refresh -s project)');
  const types = graphql(`{ repository(owner:"${OWNER}", name:"${REPO}"){ issueTypes(first:25){ nodes{ name } } } }`)
    .data.repository.issueTypes.nodes.map((n) => n.name);
  for (const t of new Set(plan.issues.map((i) => i.type))) if (!types.includes(t)) throw new Error(`issue type ${t} missing on the repository`);
  if (!flag('--allow-stale')) {
    git('fetch', 'origin', 'main');
    const changed = git('diff', '--name-only', plan.snapshot.sha, 'origin/main', '--', 'backlog/tasks', 'docs/ROADMAP.md').trim();
    if (changed) throw new Error(`backlog changed on origin/main since the snapshot; re-run the dry run and get the plan re-approved:\n${changed}`);
  }
}

function applyLabels(plan, m) {
  const existing = new Map(ghJson(['label', 'list', '--limit', '1000', '--json', 'name']).map((l) => [l.name, true]));
  for (const r of plan.labels.rename) {
    const k = `label-rename:${r.from}`;
    if (m.done[k]) continue;
    if (existing.has(r.from) && !existing.has(r.to)) {
      gh(['label', 'edit', r.from, '--name', r.to, '--description', r.description], { write: true });
      existing.delete(r.from); existing.set(r.to, true);
    } else if (existing.has(r.from)) console.warn(`  both ${r.from} and ${r.to} exist; leaving ${r.from} for the owner`);
    m.done[k] = true; saveMapping(m);
  }
  for (const d of plan.labels.delete) {
    const k = `label-delete:${d}`;
    if (m.done[k]) continue;
    if (existing.has(d)) gh(['label', 'delete', d, '--yes'], { write: true });
    m.done[k] = true; saveMapping(m);
  }
  for (const l of plan.labels.create) {
    const k = `label:${l.name}`;
    if (m.done[k]) continue;
    if (!existing.has(l.name)) gh(['label', 'create', l.name, '--color', l.color, '--description', l.description], { write: true });
    m.done[k] = true; saveMapping(m);
  }
}

function applyMilestones(plan, m) {
  const existing = new Set(ghJson(['api', `repos/${OWNER}/${REPO}/milestones?state=all&per_page=100`]).map((x) => x.title));
  for (const ms of plan.milestones) {
    const k = `milestone:${ms.title}`;
    if (m.done[k]) continue;
    if (!existing.has(ms.title)) gh(['api', '-X', 'POST', `repos/${OWNER}/${REPO}/milestones`, '-f', `title=${ms.title}`, '-f', `description=${ms.description}`], { write: true });
    m.done[k] = true; saveMapping(m);
  }
}

// Re-find issues created by an earlier, interrupted run.
function rediscover(m) {
  for (const i of ghJson(['issue', 'list', '--state', 'all', '--limit', '1000', '--json', 'number,body'])) {
    const k = MARKER_RE.exec(i.body ?? '')?.[1];
    if (k && !m.issues[k]) { m.issues[k] = i.number; console.log(`  found ${k} as #${i.number}`); }
  }
  saveMapping(m);
}

function applyIssues(plan, m) {
  for (const i of plan.issues) {
    if (m.issues[i.key]) continue;
    const a = ['issue', 'create', '--title', i.title, '--type', i.type];
    if (i.parent) a.push('--parent', String(m.issues[i.parent]));
    if (i.milestone) a.push('--milestone', i.milestone);
    if (i.labels.length) a.push('--label', i.labels.join(','));
    // Created with plain task-M mentions; step 4 rewrites them to #X.
    const url = withBodyFile(finalizeBody(i.body, {}), (f) => gh([...a, '--body-file', f], { write: true })).trim();
    const n = Number(/\/issues\/(\d+)\s*$/.exec(url)?.[1]);
    if (!n) throw new Error(`could not read the issue number from: ${url}`);
    m.issues[i.key] = n; saveMapping(m);
    console.log(`  ${i.key} → #${n}`);
  }
}

function applyBodies(plan, m) {
  for (const i of plan.issues) {
    const k = `body:${i.key}`;
    if (m.done[k]) continue;
    const created = finalizeBody(i.body, {});
    const final = finalizeBody(i.body, m.issues);
    if (final !== created) withBodyFile(final, (f) => gh(['issue', 'edit', String(m.issues[i.key]), '--body-file', f], { write: true }));
    m.done[k] = true; saveMapping(m);
  }
}

function applyEdges(plan, m) {
  for (const i of plan.issues) {
    const pending = i.blockedBy.filter((b) => !m.done[`edge:${i.key}<${b}`]);
    if (!pending.length) continue;
    const bb = ghJson(['issue', 'view', String(m.issues[i.key]), '--json', 'blockedBy']).blockedBy;
    const current = new Set((Array.isArray(bb) ? bb : bb?.nodes ?? []).map((b) => b.number));
    const add = pending.map((b) => m.issues[b]).filter((n) => !current.has(n));
    if (add.length) gh(['issue', 'edit', String(m.issues[i.key]), '--add-blocked-by', add.join(',')], { write: true });
    for (const b of pending) m.done[`edge:${i.key}<${b}`] = true;
    saveMapping(m);
  }
}

function applyProject(plan, m) {
  const list = ghJson(['project', 'list', '--owner', OWNER, '--format', 'json', '--limit', '100']).projects ?? [];
  let p = list.find((x) => x.title === plan.project.title);
  if (!p) p = JSON.parse(gh(['project', 'create', '--owner', OWNER, '--title', plan.project.title, '--format', 'json'], { write: true }));
  m.project = { number: p.number, id: p.id }; saveMapping(m);
  if (!m.done['project-link']) {
    gh(['project', 'link', String(p.number), '--owner', OWNER, '--repo', `${OWNER}/${REPO}`], { write: true });
    m.done['project-link'] = true; saveMapping(m);
  }
  for (const i of plan.issues) {
    const k = `item:${i.key}`;
    if (m.done[k]) continue;
    gh(['project', 'item-add', String(p.number), '--owner', OWNER, '--url', `https://github.com/${OWNER}/${REPO}/issues/${m.issues[i.key]}`], { write: true });
    m.done[k] = true; saveMapping(m);
  }
  const q = graphql(`query($id: ID!){ node(id:$id){ ... on ProjectV2 { views(first:50){ nodes{ name } } fields(first:50){ nodes{ ... on ProjectV2FieldCommon { id name } } } } } }`, { id: p.id });
  const views = new Set(q.data.node.views.nodes.map((v) => v.name));
  const fields = new Map(q.data.node.fields.nodes.map((f) => [f.name, f.id]));
  for (const v of plan.project.views) {
    if (views.has(v.name)) continue;
    const ids = (v.fields ?? []).map((f) => fields.get(f)).filter(Boolean);
    const conf = ids.length ? `, configuration: { visibleFieldIds: ${JSON.stringify(ids)} }` : '';
    graphql(`mutation($id: ID!){ createProjectV2View(input:{ projectId:$id, name:${JSON.stringify(v.name)}, layout:${v.layout}${conf} }){ projectV2View{ id } } }`, { id: p.id }, true);
  }
}

function apply() {
  const plan = JSON.parse(fs.readFileSync(path.join(HERE, 'plan.json'), 'utf8'));
  if (plan.checks.some((c) => !c.ok)) throw new Error('plan.json has failed checks');
  preflight(plan);
  const m = loadMapping();
  m.snapshot = plan.snapshot.sha;
  console.log('1/6 labels'); applyLabels(plan, m);
  console.log('2/6 milestones'); applyMilestones(plan, m);
  console.log('3/6 issues'); rediscover(m); applyIssues(plan, m);
  console.log('4/6 bodies (task-M → #X)'); applyBodies(plan, m);
  console.log('5/6 blocked-by edges'); applyEdges(plan, m);
  console.log('6/6 project'); applyProject(plan, m);
  console.log('\nDone. Owner: turn on auto-add for the Project in the UI (task-107 step 1.4) and set the view grouping:');
  for (const v of plan.project.views) console.log(`  - ${v.name}: ${v.ui}`);
}

if (flag('--apply')) {
  try { apply(); } catch (e) { console.error(`\napply stopped: ${e.message}\nmapping.json keeps progress; fix the cause and run --apply again.`); process.exit(1); }
} else dryRun();
