// Functional core of the task-107 migration: snapshot data in, plan out.
// No I/O here; migrate.mjs reads the snapshot and runs gh.

import path from 'node:path';
import * as cfg from './config.mjs';

const TASK_FILE = /^backlog\/(tasks|completed)\/(task-(\d+))-[^/]+\.md$/;
const PLACEHOLDER = /\{\{issue:([a-z0-9:-]+)\}\}/g;
export const MARKER = (key) => `<!-- backlog-migration: ${key} -->`;
export const MARKER_RE = /<!-- backlog-migration: ([a-z0-9:-]+) -->/;

const taskNum = (id) => Number(id.split('-')[1]);

// ── Parsing ──────────────────────────────────────────────────────────────

export function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error('no frontmatter');
  const fm = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith('[') && v.endsWith(']')) v = v.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean);
    fm[kv[1]] = v;
  }
  return { fm, body: m[2].replace(/\r\n/g, '\n').trim() };
}

const cells = (row) => row.split('|').slice(1, -1).map((c) => c.trim());
const taskIdsIn = (s) => [...s.matchAll(/backlog\/tasks\/(task-\d+)-/g)].map((m) => m[1]);

// Task → milestone from the ROADMAP's task columns, and each C/D/F
// milestone's "Delivers" text.
export function parseRoadmap(text) {
  const taskMilestone = {};
  const delivers = {};
  let section = null;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (/^## Phase A\b/.test(line)) section = 'A';
    else if (/^### A12\+/.test(line)) section = 'A12+';
    else if (/^## Phase B\b/.test(line)) section = 'B';
    else if (/^## Phase [CDF]\b/.test(line)) section = 'CDF';
    else if (/^## /.test(line)) section = null;
    if (!section) continue;
    if (section === 'B') {
      for (const id of taskIdsIn(line)) taskMilestone[id] ??= 'B';
      continue;
    }
    if (!line.startsWith('|')) continue;
    const c = cells(line);
    if (section === 'CDF') {
      if (!/^[CDF]\d$/.test(c[0])) continue;
      delivers[c[0]] = c[1];
      for (const id of taskIdsIn(c[2])) taskMilestone[id] = c[0];
    } else {
      // Phase A and A12+ tables: | Step | Topic | Task | Status |; only the Task column counts.
      if (c.length < 3) continue;
      for (const id of taskIdsIn(c[2])) taskMilestone[id] = section;
    }
  }
  return { taskMilestone, delivers };
}

// ── Body rewriting ───────────────────────────────────────────────────────

const MENTION = /(?<![\w/.-])task-(\d+)(?![\w-]|\.\w)/g;
const RANGE = /(?<![\w/.-])task-(\d+)\s*(?:…|\.\.\.|–)\s*(\d+)(?![\w-]|\.\w)/g;
const LINK = /\[([^\]]*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g;

function pathExists(p, repoPaths) {
  if (repoPaths.has(p)) return true;
  const dir = p.replace(/\/$/, '') + '/';
  for (const q of repoPaths) if (q.startsWith(dir)) return true;
  return false;
}

// Returns { text, warnings }. Open-task references become {{issue:task-M}}
// placeholders (resolved to #X by finalizeBody); completed-task mentions
// become links to their frozen file; relative links become absolute.
export function rewriteBody(body, ctx) {
  const { sourcePath, open, completed, repoPaths } = ctx;
  const dir = path.posix.dirname(sourcePath);
  const warnings = [];
  const out = [];
  let fenced = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; out.push(line); continue; }
    if (fenced) { out.push(line); continue; }
    const parts = line.split(/(`[^`]*`|\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\))/);
    out.push(parts.map((seg, i) => {
      if (i % 2 === 0) return rewriteMentions(seg, ctx, warnings);
      if (seg.startsWith('`')) return seg;
      return seg.replace(LINK, (whole, text, target, title) => {
        if (/^([a-z]+:|#)/i.test(target)) return whole;
        const [p, frag] = target.split('#');
        const resolved = path.posix.normalize(path.posix.join(dir, p));
        const tm = TASK_FILE.exec(resolved);
        if (tm && tm[1] === 'tasks' && open.has(tm[2])) {
          const ph = `{{issue:${tm[2]}}}`;
          return text.trim() === tm[2] ? ph : `${text} (${ph})`;
        }
        if (!pathExists(resolved, repoPaths)) warnings.push(`broken link ${target} in ${sourcePath} (→ ${resolved})`);
        return `[${text}](${cfg.BLOB}${resolved}${frag !== undefined ? '#' + frag : ''}${title})`;
      });
    }).join(''));
  }
  return { text: out.join('\n'), warnings };
}

// "task-21…27" becomes an explicit list, since issue numbers need not be consecutive.
const expandRanges = (seg) => seg.replace(RANGE, (whole, a, b) => {
  const [lo, hi] = [Number(a), Number(b)];
  if (!(hi > lo && hi - lo <= 100)) return whole;
  return Array.from({ length: hi - lo + 1 }, (_, i) => `task-${lo + i}`).join(', ');
});

function rewriteMentions(seg, { open, completed, sourcePath }, warnings) {
  return expandRanges(seg).replace(MENTION, (whole, n) => {
    const id = `task-${n}`;
    if (open.has(id)) return `{{issue:${id}}}`;
    if (completed.has(id)) return `[${id}](${cfg.BLOB}${completed.get(id)})`;
    warnings.push(`mention of unknown ${id} in ${sourcePath}: left as text`);
    return whole;
  });
}

// numbers: { key → issue number }. Unknown keys stay readable as the task id.
export function finalizeBody(text, numbers = {}) {
  return text.replace(PLACEHOLDER, (_, key) => (numbers[key] ? `#${numbers[key]}` : key));
}

// ── Plan ─────────────────────────────────────────────────────────────────

const roadmapLink = (anchor) => `${cfg.BLOB}docs/ROADMAP.md#${anchor}`;

function epicBody(epic, milestoneDesc) {
  return [
    '## Scope', '', epic.scope, '',
    '## Roadmap', '', ...epic.roadmap.map((a) => `- [docs/ROADMAP.md#${a}](${roadmapLink(a)})`), '',
    '## Milestones', '', ...epic.milestones.map((m) => `- **${m}**: ${milestoneDesc[m]}`), '',
    '## Children', '', 'Every task of this area is a direct sub-issue of this epic; priority labels order them and blocked-by links gate them (ADR-0009).', '',
    MARKER(epic.key),
  ].join('\n');
}

function refinementBody(r, sha) {
  return [
    '## Goal', '', r.goal, '',
    '## Context', '',
    `- [docs/VISION.md](${cfg.BLOB}docs/VISION.md): scope, non-goals, references.`,
    `- [docs/ROADMAP.md](${cfg.BLOB}docs/ROADMAP.md): phases, milestones and their order.`,
    `- [ADR-0009](${cfg.BLOB}docs/adr/0009-backlog-tooling.md) §7: the owner's rule "refine before building" as blocked-by links.`,
    '- The sub-issues of this issue\'s epic.', '',
    '## Deliverables', '',
    '- Issue bodies updated with the agreed goals and acceptance criteria; new issues for splits, closed issues for dropped work.',
    '- Owner decisions recorded in this issue (comment or Notes) and, where they are costly to reverse, as ADRs.', '',
    '## Acceptance criteria', '',
    '- [ ] Every open issue in scope was reviewed with the owner; changes are applied to the issues.',
    '- [ ] Open questions are answered or filed as `owner-decision` issues.',
    '- [ ] The issues this refinement blocks can start.', '',
    '## Notes', '',
    `- Added by the task-107 migration (owner's rule "refine before building", ADR-0009 §7); snapshot ${sha}.`, '',
    MARKER(r.key),
  ].join('\n');
}

function taskType(id, fm, labels) {
  if (cfg.TYPE_OVERRIDES[id]) return cfg.TYPE_OVERRIDES[id];
  if (!['C', 'D', 'F'].includes(fm.phase)) return ['Task', `phase ${fm.phase}`];
  const forcing = (fm.labels ?? []).filter((l) => cfg.TASK_TYPE_LABELS.includes(l));
  if (forcing.length) return ['Task', `label ${forcing.join(', ')}`];
  return ['Feature', 'player-visible behaviour'];
}

function mapLabels(raw) {
  const out = [];
  for (const l of raw ?? []) {
    if (cfg.DROPPED_LABELS.includes(l)) continue;
    const name = cfg.LABEL_ALIASES[l] ?? l;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

const priorityOf = (key) => Object.entries(cfg.PRIORITIES).filter(([, ks]) => ks.includes(key)).map(([p]) => p);

// input: { sha, files: {path: text} (backlog/**), roadmap: text, repoPaths: Set }
export function buildPlan({ sha, files, roadmap, repoPaths }) {
  const warnings = [];
  const fail = [];
  const open = new Map();
  const completed = new Map();
  const seen = new Map();
  for (const p of Object.keys(files).sort()) {
    const m = TASK_FILE.exec(p);
    if (!m) continue;
    const { fm } = parseFrontmatter(files[p]);
    const id = fm.id ?? m[2];
    if (id !== m[2]) fail.push(`${p}: frontmatter id ${id} differs from file name`);
    if (seen.has(id)) fail.push(`duplicate id ${id}: ${seen.get(id)} and ${p}`);
    seen.set(id, p);
    (m[1] === 'tasks' ? open : completed).set(id, p);
  }

  const { taskMilestone, delivers } = parseRoadmap(roadmap);
  const milestoneDesc = { ...cfg.MILESTONE_DESCRIPTIONS, ...delivers };
  const milestones = cfg.MILESTONE_ORDER.map((title) => {
    if (!milestoneDesc[title]) fail.push(`milestone ${title} has no description`);
    return { title, description: milestoneDesc[title] ?? '' };
  });

  // Labels.
  const usedTopic = new Set();
  const issues = [];
  for (const e of cfg.EPICS) {
    issues.push({ key: e.key, kind: 'epic', title: e.title, type: 'Epic', parent: null, milestone: null, priority: null, labels: [], body: epicBody(e, milestoneDesc) });
  }
  const taskIds = [...open.keys()].sort((a, b) => (a === 'task-107' ? -1 : b === 'task-107' ? 1 : taskNum(a) - taskNum(b)));
  const deps = [];
  for (const id of taskIds) {
    const p = open.get(id);
    const { fm, body } = parseFrontmatter(files[p]);
    const labels = mapLabels(fm.labels);
    labels.forEach((l) => usedTopic.add(l));
    const milestone = cfg.MILESTONE_OVERRIDES[id] ?? taskMilestone[id] ?? null;
    const parent = milestone ? cfg.EPIC_BY_MILESTONE[milestone] : null;
    const pr = priorityOf(id);
    if (pr.length !== 1) fail.push(`${id}: ${pr.length} priorities (${pr.join(', ') || 'none'})`);
    const [type, typeReason] = taskType(id, fm, fm.labels ?? []);
    const rw = rewriteBody(body, { sourcePath: p, open, completed, repoPaths });
    warnings.push(...rw.warnings);
    const footer = `---\n\n<sub>Migrated from [${p}](https://github.com/${cfg.OWNER}/${cfg.REPO}/blob/${sha}/${p}) at ${sha}; created ${fm.created}.</sub>\n\n${MARKER(id)}`;
    issues.push({ key: id, kind: 'task', title: fm.title, type, typeReason, parent, milestone, priority: pr[0] ?? null,
      labels: [...labels, ...(pr[0] ? [`priority:${pr[0]}`] : [])], source: p, phase: fm.phase, created: fm.created, body: `${rw.text}\n\n${footer}` });
    for (const d of fm.dependencies ?? []) deps.push({ from: id, to: d });
  }
  for (const r of cfg.REFINEMENTS) {
    const pr = priorityOf(r.key);
    issues.push({ key: r.key, kind: 'refinement', title: r.title, type: 'Task', typeReason: 'refinement session', parent: r.epic, milestone: r.milestone,
      priority: pr[0], labels: ['owner-decision', `priority:${pr[0]}`], body: refinementBody(r, sha) });
    usedTopic.add('owner-decision');
  }

  // Labels to create: priority + topic labels in use, minus those reached by renaming a default label.
  const renamedTo = new Set(cfg.DEFAULT_LABELS.rename.map((r) => r.to));
  const create = [...cfg.PRIORITY_LABELS];
  for (const l of [...usedTopic].sort()) {
    if (renamedTo.has(l)) continue;
    const d = cfg.TOPIC_LABELS[l];
    if (!d) { fail.push(`label ${l} has no description in config.mjs`); continue; }
    create.push({ name: l, ...d });
  }
  const droppedLabels = new Map();
  for (const id of taskIds) for (const l of parseFrontmatter(files[open.get(id)]).fm.labels ?? []) {
    if (cfg.DROPPED_LABELS.includes(l)) droppedLabels.set(l, (droppedLabels.get(l) ?? 0) + 1);
  }

  // Edges: from = blocked issue, to = blocker.
  const keys = new Set(issues.map((i) => i.key));
  const original = [];
  const dropped = [];
  for (const e of deps) {
    if (open.has(e.to)) original.push(e);
    else if (completed.has(e.to)) dropped.push({ ...e, reason: 'target completed' });
    else fail.push(`${e.from} depends on ${e.to}, which exists nowhere`);
  }
  const added = [];
  for (const e of cfg.ADDED_EDGES) {
    if (!keys.has(e.from) || !keys.has(e.to)) { fail.push(`added edge ${e.from} → ${e.to}: unknown issue`); continue; }
    if (original.some((o) => o.from === e.from && o.to === e.to)) warnings.push(`added edge ${e.from} → ${e.to} already in frontmatter`);
    else added.push(e);
  }
  const edges = [...original, ...added];
  for (const i of issues) {
    i.blockedBy = edges.filter((e) => e.from === i.key).map((e) => e.to);
    i.blocking = edges.filter((e) => e.to === i.key).map((e) => e.from);
  }

  const plan = {
    snapshot: { sha, repo: `${cfg.OWNER}/${cfg.REPO}`, openTasks: open.size, completedTasks: completed.size },
    labels: { create, rename: cfg.DEFAULT_LABELS.rename, delete: cfg.DEFAULT_LABELS.delete, keep: cfg.DEFAULT_LABELS.keep,
      droppedFromFrontmatter: Object.fromEntries(droppedLabels), aliases: cfg.LABEL_ALIASES },
    milestones,
    issues,
    edges: { original, added, dropped },
    project: { title: cfg.PROJECT_TITLE, views: cfg.PROJECT_VIEWS },
    nextTask: nextTask(issues),
    warnings: [...new Set(warnings)],
  };
  plan.checks = runChecks(plan, fail);
  return plan;
}

// What ADR-0009's next-task command should print right after apply.
function nextTask(issues) {
  return issues
    .map((i, order) => ({ ...i, order }))
    .filter((i) => i.kind !== 'epic' && i.blockedBy.length === 0)
    .sort((a, b) => a.priority.localeCompare(b.priority) || a.order - b.order)
    .slice(0, 5)
    .map((i) => ({ key: i.key, priority: i.priority, title: i.title }));
}

function findCycle(issues) {
  const by = new Map(issues.map((i) => [i.key, i.blockedBy]));
  const state = new Map();
  const visit = (k, stack) => {
    if (state.get(k) === 2) return null;
    if (state.get(k) === 1) return [...stack.slice(stack.indexOf(k)), k];
    state.set(k, 1);
    for (const n of by.get(k) ?? []) { const c = visit(n, [...stack, k]); if (c) return c; }
    state.set(k, 2);
    return null;
  };
  for (const k of by.keys()) { const c = visit(k, []); if (c) return c; }
  return null;
}

function runChecks(plan, fail) {
  const L = cfg.LIMITS;
  const nonEpic = plan.issues.filter((i) => i.kind !== 'epic');
  const longest = Math.max(...plan.issues.map((i) => finalizeBody(i.body).length));
  const children = cfg.EPICS.map((e) => [e.title, nonEpic.filter((i) => i.parent === e.key).length]);
  const maxBlockedBy = Math.max(...plan.issues.map((i) => i.blockedBy.length));
  const maxBlocking = Math.max(...plan.issues.map((i) => i.blocking.length));
  const cycle = findCycle(plan.issues);
  const checks = [
    { name: 'No duplicate task ids; frontmatter ids match file names', ok: !fail.some((f) => /duplicate id|differs from file/.test(f)) },
    { name: 'Every task and refinement issue has a milestone and a parent epic', ok: nonEpic.every((i) => i.milestone && i.parent),
      detail: nonEpic.filter((i) => !i.milestone || !i.parent).map((i) => i.key).join(', ') || undefined },
    { name: 'Every task and refinement issue has exactly one priority', ok: nonEpic.every((i) => i.priority) && !fail.some((f) => /priorities/.test(f)) },
    { name: `Every issue body ≤ ${L.bodyChars} characters`, ok: longest <= L.bodyChars, detail: `longest ${longest}` },
    { name: `Every epic has ≤ ${L.childrenPerEpic} children`, ok: children.every(([, n]) => n <= L.childrenPerEpic), detail: children.map(([t, n]) => `${t}: ${n}`).join('; ') },
    { name: `Every issue has ≤ ${L.edgesPerRelation} blockers and ≤ ${L.edgesPerRelation} blocked issues`, ok: maxBlockedBy <= L.edgesPerRelation && maxBlocking <= L.edgesPerRelation,
      detail: `max blocked-by ${maxBlockedBy}, max blocking ${maxBlocking}` },
    { name: 'Every dependency target exists (open or completed)', ok: !fail.some((f) => /exists nowhere|unknown issue/.test(f)) },
    { name: 'No blocked-by cycle', ok: !cycle, detail: cycle?.join(' → ') },
    { name: 'Every label has a color and description; every milestone a description', ok: !fail.some((f) => /no description/.test(f)) },
  ];
  if (fail.length) checks.push({ name: 'Other errors', ok: false, detail: fail.join('; ') });
  return checks;
}

// ── Markdown rendering ───────────────────────────────────────────────────

const PRIOS = ['p0', 'p1', 'p2', 'p3'];
const esc = (s) => String(s).replace(/\|/g, '\\|');

export function renderMarkdown(plan) {
  const issues = plan.issues;
  const title = new Map(issues.map((i) => [i.key, i.title]));
  const label = (k) => (k.startsWith('task-') ? k : title.get(k));
  const epics = issues.filter((i) => i.kind === 'epic');
  const nonEpic = issues.filter((i) => i.kind !== 'epic');
  const tasks = issues.filter((i) => i.kind === 'task');
  const ok = plan.checks.every((c) => c.ok);
  const L = [];
  L.push('# Backlog migration plan (task-107, dry run)', '');
  L.push(`Generated by \`node scripts/backlog-migration/migrate.mjs\` from snapshot \`${plan.snapshot.sha}\` of ${plan.snapshot.repo}. No API call was made. Nothing is created until the owner approves this plan and the agent runs \`--apply\`.`, '');
  L.push('## Summary', '');
  L.push(`- **${issues.length} issues**: ${epics.length} epics, ${tasks.length} tasks (every open task file), ${nonEpic.length - tasks.length} refinement issues.`);
  L.push(`- **Labels**: create ${plan.labels.create.length}, rename ${plan.labels.rename.length}, delete ${plan.labels.delete.length}, keep ${plan.labels.keep.length}. **Milestones**: ${plan.milestones.length}.`);
  L.push(`- **Blocked-by edges**: ${plan.edges.original.length + plan.edges.added.length} (${plan.edges.original.length} from frontmatter + ${plan.edges.added.length} added); ${plan.edges.dropped.length} frontmatter dependencies dropped (target completed).`);
  L.push(`- **Checks**: ${ok ? 'all pass' : '**FAILED**'} (${plan.checks.filter((c) => c.ok).length}/${plan.checks.length}). **Warnings**: ${plan.warnings.length}.`, '');

  L.push('### Issues per epic and priority', '');
  L.push('| Epic | p0 | p1 | p2 | p3 | Total | Feature | Task |', '|---|---|---|---|---|---|---|---|');
  for (const e of epics) {
    const ch = nonEpic.filter((i) => i.parent === e.key);
    L.push(`| ${e.title} | ${PRIOS.map((p) => ch.filter((i) => i.priority === p).length || '').join(' | ')} | ${ch.length} | ${ch.filter((i) => i.type === 'Feature').length} | ${ch.filter((i) => i.type === 'Task').length} |`);
  }
  L.push(`| **All** | ${PRIOS.map((p) => nonEpic.filter((i) => i.priority === p).length).join(' | ')} | ${nonEpic.length} | ${nonEpic.filter((i) => i.type === 'Feature').length} | ${nonEpic.filter((i) => i.type === 'Task').length} |`, '');

  L.push('### Next task right after apply', '', 'What ADR-0009\'s next-task command should list (open, unblocked, unassigned; priority, then creation order):', '');
  for (const n of plan.nextTask) L.push(`1. ${n.key} — ${n.priority} — ${n.title}`);
  L.push('');

  L.push('### Feature vs Task', '', 'Rule: `Feature` for player-visible behaviour in phases C, D, F; `Task` for phases A and B, for `research`, `owner-decision`, `design` or `content` labels, and for the overrides below (decided by agent, owner to confirm).', '');
  const feats = tasks.filter((i) => i.type === 'Feature');
  L.push(`**Feature (${feats.length})**: ${feats.map((i) => i.key).join(', ')}.`, '');
  const ov = tasks.filter((i) => i.type === 'Task' && ['C', 'D', 'F'].includes(i.phase));
  L.push(`**Task in phases C, D, F (${ov.length})**:`, '');
  for (const i of ov) L.push(`- ${i.key} ${i.title} — ${i.typeReason}`);
  L.push('', `**Task in phases A, B (${tasks.filter((i) => !['C', 'D', 'F'].includes(i.phase)).length})** and the ${nonEpic.length - tasks.length} refinement issues.`, '');

  L.push('### Checks', '');
  for (const c of plan.checks) L.push(`- [${c.ok ? 'x' : ' '}] ${c.name}${c.detail ? ` — ${c.detail}` : ''}`);
  L.push('');
  if (plan.warnings.length) {
    L.push('### Warnings', '');
    for (const w of plan.warnings) L.push(`- ${w}`);
    L.push('');
  }

  L.push('## Labels', '');
  L.push('| Action | Label | Color | Description |', '|---|---|---|---|');
  for (const r of plan.labels.rename) L.push(`| rename \`${r.from}\` → | \`${r.to}\` | keep | ${esc(r.description)} |`);
  for (const d of plan.labels.delete) L.push(`| delete | \`${d}\` | | replaced by the issue type |`);
  for (const k of plan.labels.keep) L.push(`| keep | \`${k}\` | | GitHub default |`);
  for (const l of plan.labels.create) L.push(`| create | \`${l.name}\` | \`#${l.color}\` | ${esc(l.description)} |`);
  L.push('', `Frontmatter labels not migrated (area or phase, carried by the epic or milestone): ${Object.entries(plan.labels.droppedFromFrontmatter).map(([l, n]) => `\`${l}\` (${n})`).join(', ')}. Aliases: ${Object.entries(plan.labels.aliases).map(([a, b]) => `\`${a}\` → \`${b}\``).join(', ')}.`, '');

  L.push('## Milestones', '', '| Milestone | Issues | Description |', '|---|---|---|');
  for (const m of plan.milestones) L.push(`| ${m.title} | ${nonEpic.filter((i) => i.milestone === m.title).length} | ${esc(m.description)} |`);
  L.push('');

  L.push('## Epics', '', '| Epic | Milestones | Children |', '|---|---|---|');
  for (const e of epics) {
    const ch = nonEpic.filter((i) => i.parent === e.key);
    L.push(`| ${e.title} | ${[...new Set(ch.map((i) => i.milestone))].join(', ')} | ${ch.length} |`);
  }
  L.push('');

  L.push('## Issues', '', 'Creation order (top to bottom) after the epics. Blocked by lists blockers from frontmatter and *added* ones in italics.', '');
  L.push('| # | Key | Title | Type | Epic | Milestone | Priority | Labels | Blocked by |', '|---|---|---|---|---|---|---|---|---|');
  const epicShort = new Map(epics.map((e) => [e.key, e.title.replace(/ \(.*\)$/, '')]));
  const addedSet = new Set(plan.edges.added.map((e) => `${e.from}>${e.to}`));
  nonEpic.forEach((i, n) => {
    const bb = i.blockedBy.map((b) => (addedSet.has(`${i.key}>${b}`) ? `*${b}*` : b)).join(', ');
    L.push(`| ${n + 1} | ${i.key} | ${esc(i.title)} | ${i.type} | ${epicShort.get(i.parent)} | ${i.milestone} | ${i.priority} | ${i.labels.filter((l) => !l.startsWith('priority:')).join(', ')} | ${bb} |`);
  });
  L.push('');

  L.push('## Blocked-by edges', '');
  L.push(`### Added (${plan.edges.added.length})`, '', '| Blocked | Blocker | Reason |', '|---|---|---|');
  for (const e of plan.edges.added) L.push(`| ${label(e.from)} | ${label(e.to)} | ${e.reason} |`);
  L.push('', `### Dropped (${plan.edges.dropped.length}): the target task is completed`, '');
  const byFrom = new Map();
  for (const e of plan.edges.dropped) byFrom.set(e.from, [...(byFrom.get(e.from) ?? []), e.to]);
  for (const [f, ts] of byFrom) L.push(`- ${f} → ${ts.join(', ')}`);
  L.push('', `### From frontmatter (${plan.edges.original.length})`, '', 'Listed per issue in the Issues table above (non-italic entries).', '');

  L.push('## Project', '', `User-level Project "${plan.project.title}", linked to the repository; every created issue added with \`gh project item-add\`. Views: the run renames the default "View 1" to the first view, creates the others and sets name, layout, filter and visible fields; the API cannot set grouping, so the owner sets the rest in the UI:`, '');
  for (const v of plan.project.views) L.push(`- **${v.name}** (${v.layout.replace('_LAYOUT', '').toLowerCase()}): ${v.ui}`);
  L.push('');
  return L.join('\n');
}
