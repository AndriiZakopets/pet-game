#!/usr/bin/env node
// task-107 backlog migration: imperative shell around plan.mjs.
//
//   node scripts/backlog-migration/migrate.mjs [--dry-run] [--snapshot <rev>]
//       Reads backlog/ and docs/ROADMAP.md from the snapshot commit (default
//       origin/main) with git only, writes plan.md and plan.json next to this
//       file. Makes no API call. Exits 1 when a check fails.
//
//   node scripts/backlog-migration/migrate.mjs --apply [--allow-stale] [--plan <file>] [--mapping <file>]
//       Executes the committed plan.json (task-107 step 4) with gh. Only after
//       the owner has approved the plan. Idempotent and resumable: every
//       finished step is written to mapping.json at once, and issues created by
//       an interrupted run are found again by their hidden marker.
//
// Environment: GH (gh binary, or a .mjs stub run with node), BACKLOG_MIGRATION_OWNER
// and BACKLOG_MIGRATION_REPO (config.mjs), BACKLOG_MIGRATION_PACE_MS (ms per
// write, default 1100), BACKLOG_MIGRATION_HOURLY_CAP (writes per rolling hour,
// default 450), BACKLOG_MIGRATION_RETRY_MS (first wait after a secondary rate
// limit, default 60000).

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlan, renderMarkdown, finalizeBody, MARKER_RE } from './plan.mjs';
import { OWNER, REPO } from './config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const NWO = `${OWNER}/${REPO}`;
const GH = process.env.GH ?? 'gh';
const PACE_MS = Number(process.env.BACKLOG_MIGRATION_PACE_MS ?? 1100);
const HOURLY_CAP = Number(process.env.BACKLOG_MIGRATION_HOURLY_CAP ?? 450);
const RETRY_MS = Number(process.env.BACKLOG_MIGRATION_RETRY_MS ?? 60000);
const RETRIES = 5;
const RATE_LIMITED = /secondary rate limit|submitted too quickly|abuse/i;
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

// ── gh with write pacing ─────────────────────────────────────────────────

const sleep = (ms) => { if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
let nextWriteAt = 0;
const writeLog = []; // timestamps of writes in the last hour
let writesTotal = 0;

// Waits so that writes average ≤ 1 per PACE_MS and ≤ HOURLY_CAP per rolling hour.
function pace(n) {
  sleep(nextWriteAt - Date.now());
  for (;;) {
    while (writeLog.length && writeLog[0] <= Date.now() - 3600_000) writeLog.shift();
    if (writeLog.length + n <= HOURLY_CAP || !writeLog.length) break;
    const until = writeLog[writeLog.length + n - HOURLY_CAP - 1] + 3600_000;
    console.log(`  hourly cap of ${HOURLY_CAP} writes reached; pausing until ${new Date(until).toISOString()}`);
    sleep(until - Date.now());
  }
}

function exec(a, input) {
  const [cmd, pre] = /\.m?js$/.test(GH) ? [process.execPath, [GH]] : [GH, []];
  return spawnSync(cmd, [...pre, ...a], { cwd: ROOT, encoding: 'utf8', input, maxBuffer: 64 << 20 });
}

// writes: how many GitHub content writes the call makes (0 = read).
function gh(a, { writes = 0 } = {}) {
  for (let attempt = 0; ; attempt++) {
    if (writes) {
      pace(writes);
      console.log(`  gh ${a.map((x) => (/\s/.test(x) ? JSON.stringify(x) : x)).join(' ')}`);
    }
    const r = exec(a);
    if (writes) {
      const now = Date.now();
      for (let i = 0; i < writes; i++) writeLog.push(now);
      writesTotal += writes;
      nextWriteAt = now + writes * PACE_MS;
    }
    if (r.status === 0) return r.stdout;
    const err = `${r.stderr ?? ''}${r.error ? r.error.message : ''}`;
    if (RATE_LIMITED.test(err) && attempt < RETRIES) {
      const wait = RETRY_MS * (attempt + 1);
      console.warn(`  rate limited (${err.trim().split('\n')[0]}); retry ${attempt + 1}/${RETRIES} in ${Math.round(wait / 1000)} s`);
      sleep(wait);
      continue;
    }
    throw new Error(`gh ${a.join(' ')} failed:\n${err.trim()}`);
  }
}
const ghJson = (a) => JSON.parse(gh(a));
const graphql = (query, vars = {}, writes = 0) =>
  JSON.parse(gh(['api', 'graphql', '-f', `query=${query}`, ...Object.entries(vars).flatMap(([k, v]) => ['-F', `${k}=${v}`])], { writes }));

// ── Mapping ──────────────────────────────────────────────────────────────

const MAPPING = path.resolve(opt('--mapping', path.join(HERE, 'mapping.json')));
function loadMapping() {
  return fs.existsSync(MAPPING) ? JSON.parse(fs.readFileSync(MAPPING, 'utf8')) : { issues: {}, done: {} };
}
function saveMapping(m) { fs.writeFileSync(MAPPING, JSON.stringify(m, null, 2) + '\n'); }

function withBodyFile(text, fn) {
  const f = path.join(os.tmpdir(), `backlog-migration-${process.pid}.md`);
  fs.writeFileSync(f, text);
  try { return fn(f); } finally { fs.rmSync(f, { force: true }); }
}

// ── Apply steps ──────────────────────────────────────────────────────────

function preflight(plan) {
  const r = exec(['auth', 'status']);
  if (!/'project'/.test(`${r.stdout}${r.stderr}`)) throw new Error('gh token lacks the project scope (gh auth refresh -s project)');
  const types = graphql(`{ repository(owner:"${OWNER}", name:"${REPO}"){ issueTypes(first:25){ nodes{ name } } } }`)
    .data.repository.issueTypes.nodes.map((n) => n.name);
  for (const t of new Set(plan.issues.map((i) => i.type))) if (!types.includes(t)) throw new Error(`issue type ${t} missing on ${NWO}`);
  if (!flag('--allow-stale')) {
    git('fetch', 'origin', 'main');
    const changed = git('diff', '--name-only', plan.snapshot.sha, 'origin/main', '--', 'backlog/tasks', 'docs/ROADMAP.md').trim();
    if (changed) throw new Error(`backlog changed on origin/main since the snapshot; re-run the dry run and get the plan re-approved:\n${changed}`);
  }
}

function applyLabels(plan, m) {
  const existing = new Set(ghJson(['label', 'list', '-R', NWO, '--limit', '1000', '--json', 'name']).map((l) => l.name));
  for (const r of plan.labels.rename) {
    const k = `label-rename:${r.from}`;
    if (m.done[k]) continue;
    if (existing.has(r.from) && !existing.has(r.to)) {
      gh(['label', 'edit', r.from, '-R', NWO, '--name', r.to, '--description', r.description], { writes: 1 });
      existing.delete(r.from); existing.add(r.to);
    } else if (!existing.has(r.to)) {
      gh(['label', 'create', r.to, '-R', NWO, '--color', r.color, '--description', r.description], { writes: 1 });
      existing.add(r.to);
    } else if (existing.has(r.from)) console.warn(`  both ${r.from} and ${r.to} exist; leaving ${r.from} for the owner`);
    m.done[k] = true; saveMapping(m);
  }
  for (const d of plan.labels.delete) {
    const k = `label-delete:${d}`;
    if (m.done[k]) continue;
    if (existing.has(d)) gh(['label', 'delete', d, '-R', NWO, '--yes'], { writes: 1 });
    m.done[k] = true; saveMapping(m);
  }
  for (const l of plan.labels.create) {
    const k = `label:${l.name}`;
    if (m.done[k]) continue;
    if (!existing.has(l.name)) gh(['label', 'create', l.name, '-R', NWO, '--color', l.color, '--description', l.description], { writes: 1 });
    m.done[k] = true; saveMapping(m);
  }
}

function applyMilestones(plan, m) {
  const existing = new Set(ghJson(['api', `repos/${NWO}/milestones?state=all&per_page=100`]).map((x) => x.title));
  for (const ms of plan.milestones) {
    const k = `milestone:${ms.title}`;
    if (m.done[k]) continue;
    if (!existing.has(ms.title)) gh(['api', '-X', 'POST', `repos/${NWO}/milestones`, '-f', `title=${ms.title}`, '-f', `description=${ms.description}`], { writes: 1 });
    m.done[k] = true; saveMapping(m);
  }
}

// Re-find issues created by an earlier, interrupted run.
function rediscover(m) {
  for (const i of ghJson(['issue', 'list', '-R', NWO, '--state', 'all', '--limit', '1000', '--json', 'number,body'])) {
    const k = MARKER_RE.exec(i.body ?? '')?.[1];
    if (k && !m.issues[k]) { m.issues[k] = i.number; console.log(`  found ${k} as #${i.number}`); }
  }
  saveMapping(m);
}

// Creates each missing issue with title, body, milestone and labels only.
// Type and parent are set by ensureMeta, a tracked step, because gh sets them
// in a second request after the issue exists and an interruption there would
// otherwise leave an issue without them.
function applyIssues(plan, m) {
  for (const i of plan.issues) {
    if (m.issues[i.key]) continue;
    const a = ['issue', 'create', '-R', NWO, '--title', i.title];
    if (i.milestone) a.push('--milestone', i.milestone);
    if (i.labels.length) a.push('--label', i.labels.join(','));
    // Created with plain task-M mentions; the bodies step rewrites them to #X.
    const url = withBodyFile(finalizeBody(i.body, {}), (f) => gh([...a, '--body-file', f], { writes: 1 })).trim();
    const n = Number(/\/issues\/(\d+)\s*$/.exec(url)?.[1]);
    if (!n) throw new Error(`could not read the issue number from: ${url}`);
    m.issues[i.key] = n; saveMapping(m);
    console.log(`  ${i.key} → #${n}`);
  }
}

// Every issue, new or rediscovered: set whatever of type, parent, milestone
// and labels is missing.
function ensureMeta(plan, m) {
  for (const i of plan.issues) {
    const k = `meta:${i.key}`;
    if (m.done[k]) continue;
    const n = String(m.issues[i.key]);
    const cur = ghJson(['issue', 'view', n, '-R', NWO, '--json', 'issueType,parent,milestone,labels']);
    const a = [];
    if (cur.issueType?.name !== i.type) a.push('--type', i.type);
    if (i.parent && cur.parent?.number !== m.issues[i.parent]) a.push('--parent', String(m.issues[i.parent]));
    if (i.milestone && cur.milestone?.title !== i.milestone) a.push('--milestone', i.milestone);
    const have = new Set((cur.labels ?? []).map((l) => l.name));
    const missing = i.labels.filter((l) => !have.has(l));
    if (missing.length) a.push('--add-label', missing.join(','));
    if (a.length) gh(['issue', 'edit', n, '-R', NWO, ...a], { writes: a.length / 2 });
    m.done[k] = true; saveMapping(m);
  }
}

function applyBodies(plan, m) {
  for (const i of plan.issues) {
    const k = `body:${i.key}`;
    if (m.done[k]) continue;
    const final = finalizeBody(i.body, m.issues);
    if (final !== finalizeBody(i.body, {})) withBodyFile(final, (f) => gh(['issue', 'edit', String(m.issues[i.key]), '-R', NWO, '--body-file', f], { writes: 1 }));
    m.done[k] = true; saveMapping(m);
  }
}

// One edit per blocked issue with all its missing blockers; each blocker is one write.
function applyEdges(plan, m) {
  for (const i of plan.issues) {
    const pending = i.blockedBy.filter((b) => !m.done[`edge:${i.key}<${b}`]);
    if (!pending.length) continue;
    const bb = ghJson(['issue', 'view', String(m.issues[i.key]), '-R', NWO, '--json', 'blockedBy']).blockedBy;
    const current = new Set((Array.isArray(bb) ? bb : bb?.nodes ?? []).map((b) => b.number));
    const add = pending.map((b) => m.issues[b]).filter((n) => !current.has(n));
    if (add.length) gh(['issue', 'edit', String(m.issues[i.key]), '-R', NWO, '--add-blocked-by', add.join(',')], { writes: add.length });
    for (const b of pending) m.done[`edge:${i.key}<${b}`] = true;
    saveMapping(m);
  }
}

function applyProject(plan, m) {
  const list = ghJson(['project', 'list', '--owner', OWNER, '--closed', '--format', 'json', '--limit', '100']).projects ?? [];
  let p = list.find((x) => x.title === plan.project.title);
  if (!p) p = JSON.parse(gh(['project', 'create', '--owner', OWNER, '--title', plan.project.title, '--format', 'json'], { writes: 1 }));
  m.project = { number: p.number, id: p.id }; saveMapping(m);
  if (!m.done['project-link']) {
    gh(['project', 'link', String(p.number), '--owner', OWNER, '--repo', NWO], { writes: 1 });
    m.done['project-link'] = true; saveMapping(m);
  }
  for (const i of plan.issues) {
    const k = `item:${i.key}`;
    if (m.done[k]) continue;
    gh(['project', 'item-add', String(p.number), '--owner', OWNER, '--url', `https://github.com/${NWO}/issues/${m.issues[i.key]}`], { writes: 1 });
    m.done[k] = true; saveMapping(m);
  }
  const q = graphql(`query($id: ID!){ node(id:$id){ ... on ProjectV2 { views(first:50){ nodes{ id name filter } } fields(first:50){ nodes{ ... on ProjectV2FieldCommon { id name } } } } } }`, { id: p.id });
  const views = new Map(q.data.node.views.nodes.map((v) => [v.name, v]));
  const fields = new Map(q.data.node.fields.nodes.map((f) => [f.name, f.id]));
  for (const [idx, v] of plan.project.views.entries()) {
    const conf = (v.fields ?? []).map((f) => fields.get(f)).filter(Boolean);
    const confArg = conf.length ? `, configuration: { visibleFieldIds: ${JSON.stringify(conf)} }` : '';
    const filterArg = v.filter ? `, filter: ${JSON.stringify(v.filter)}` : '';
    let view = views.get(v.name);
    // A new project comes with a default "View 1": the first planned view takes it over.
    if (!view && idx === 0 && views.has('View 1')) {
      const old = views.get('View 1');
      graphql(`mutation($id: ID!){ updateProjectV2View(input:{ viewId:$id, name:${JSON.stringify(v.name)}, layout:${v.layout}${filterArg}${confArg} }){ projectV2View{ id } } }`, { id: old.id }, 1);
      views.delete('View 1'); views.set(v.name, { ...old, name: v.name, filter: v.filter ?? null });
      continue;
    }
    if (!view) {
      const r = graphql(`mutation($id: ID!){ createProjectV2View(input:{ projectId:$id, name:${JSON.stringify(v.name)}, layout:${v.layout}${confArg} }){ projectV2View{ id } } }`, { id: p.id }, 1);
      view = { id: r.data.createProjectV2View.projectV2View.id, name: v.name, filter: null };
      views.set(v.name, view);
    }
    if (v.filter && view.filter !== v.filter) {
      graphql(`mutation($id: ID!){ updateProjectV2View(input:{ viewId:$id, filter:${JSON.stringify(v.filter)} }){ projectV2View{ id } } }`, { id: view.id }, 1);
    }
  }
}

function apply() {
  const plan = JSON.parse(fs.readFileSync(path.resolve(opt('--plan', path.join(HERE, 'plan.json'))), 'utf8'));
  if (plan.checks.some((c) => !c.ok)) throw new Error('plan has failed checks');
  preflight(plan);
  const m = loadMapping();
  m.snapshot = plan.snapshot.sha;
  console.log(`apply to ${NWO}; pace ${PACE_MS} ms per write, cap ${HOURLY_CAP} writes per hour`);
  console.log('1/7 labels'); applyLabels(plan, m);
  console.log('2/7 milestones'); applyMilestones(plan, m);
  console.log('3/7 issues'); rediscover(m); applyIssues(plan, m);
  console.log('4/7 type, parent, milestone, labels'); ensureMeta(plan, m);
  console.log('5/7 bodies (task-M → #X)'); applyBodies(plan, m);
  console.log('6/7 blocked-by edges'); applyEdges(plan, m);
  console.log('7/7 project'); applyProject(plan, m);
  console.log(`\nDone (${writesTotal} writes this run). Owner: turn on auto-add for the Project in the UI (task-107 step 1.4) and finish the views:`);
  for (const v of plan.project.views) console.log(`  - ${v.name}: ${v.ui}`);
}

if (flag('--apply')) {
  try { apply(); } catch (e) { console.error(`\napply stopped: ${e.message}\n${path.basename(MAPPING)} keeps progress; fix the cause and run --apply again.`); process.exit(1); }
} else dryRun();
