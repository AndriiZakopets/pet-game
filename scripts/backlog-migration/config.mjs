// Static decisions for the task-107 migration (ADR-0009 revision 1, task-107 step 3).
// Everything here is data; plan.mjs turns it and the snapshot into the plan.

// Overridable for the apply tests (test/apply.test.mjs); the real run uses the defaults.
export const OWNER = process.env.BACKLOG_MIGRATION_OWNER ?? 'AndriiZakopets';
export const REPO = process.env.BACKLOG_MIGRATION_REPO ?? 'pet-game';
export const BLOB = `https://github.com/${OWNER}/${REPO}/blob/main/`;
export const PROJECT_TITLE = 'pet-game';

// ── Labels ────────────────────────────────────────────────────────────────

// Frontmatter labels that become no label: area and phase are carried by the
// epic and the milestone (ADR-0009 §1). `phase-b` is a phase label, so it is
// dropped too (decided by agent 2026-12-06, owner to confirm).
export const DROPPED_LABELS = ['epic', 'platform', 'game', 'word-game', 'bootstrap', 'phase-b'];

// Frontmatter spellings mapped to the canonical label.
export const LABEL_ALIASES = { accessibility: 'a11y', documentation: 'docs' };

// Default-label reconciliation (task-107 step 3.1).
export const DEFAULT_LABELS = {
  rename: [
    { from: 'accessibility', to: 'a11y', color: 'f143ab', description: 'Accessibility: WCAG 2.2 AA and the game accessibility baseline' },
    { from: 'documentation', to: 'docs', color: '0075ca', description: 'Documentation' },
  ],
  delete: ['bug', 'enhancement'],
  keep: ['duplicate', 'invalid', 'wontfix', 'question', 'good first issue', 'help wanted'],
};

export const PRIORITY_LABELS = [
  { name: 'priority:p0', color: 'b60205', description: 'Do now: blocks everything else' },
  { name: 'priority:p1', color: 'd93f0b', description: 'Next: repository readiness and checks before Phase B' },
  { name: 'priority:p2', color: 'fbca04', description: 'Soon: Phase B and refinement sessions' },
  { name: 'priority:p3', color: 'c5def5', description: 'Later: platform and game features, experiments' },
];

// Colors by group, so the label list reads as a few families.
const C = { process: '5319e7', quality: '0e8a16', security: 'b60205', platform: '1d76db', game: 'f9d0c4', owner: 'e99695', infra: '006b75' };

// One-line description and color per topic label. The dry run fails on a
// frontmatter label missing here, so every created label is described.
export const TOPIC_LABELS = {
  'a11y': { color: 'f143ab', description: 'Accessibility: WCAG 2.2 AA and the game accessibility baseline' },
  'ai': { color: C.process, description: 'AI agents: rules, skills, hooks, instruction budgets' },
  'audio': { color: C.game, description: 'Sound and music' },
  'budget': { color: C.owner, description: 'Affects the monthly cost budget' },
  'chore': { color: 'ededed', description: 'Repository housekeeping' },
  'ci': { color: C.infra, description: 'Continuous integration and pipeline checks' },
  'client': { color: C.game, description: 'Game client in the browser' },
  'content': { color: C.game, description: 'Content: art, audio, levels, word packs, names' },
  'core': { color: C.quality, description: 'Functional core: pure game or business logic' },
  'design': { color: C.owner, description: 'Game or product design work' },
  'docs': { color: '0075ca', description: 'Documentation' },
  'engine': { color: C.game, description: 'Game engine: simulation, physics, determinism' },
  'game-contract': { color: C.platform, description: 'The platform game contract and its kits' },
  'git': { color: C.process, description: 'Git workflow, commits, branches' },
  'i18n': { color: C.quality, description: 'Localization: Ukrainian first, English alongside' },
  'identity': { color: C.platform, description: 'Anonymous browser identity and nicknames' },
  'infra': { color: C.infra, description: 'Infrastructure and runtime pools' },
  'input': { color: C.game, description: 'Keyboard, gamepad and input actions' },
  'launch': { color: C.owner, description: 'Launch of a game to players' },
  'legal': { color: C.owner, description: 'Licenses and legal policy' },
  'levels': { color: C.game, description: 'Level design and level data' },
  'lint': { color: C.quality, description: 'Linters and formatters' },
  'live-compat': { color: C.security, description: 'Live sessions survive releases' },
  'mechanics': { color: C.game, description: 'Game mechanics' },
  'netcode': { color: C.platform, description: 'Networking, sync and wire format' },
  'owner-action': { color: C.owner, description: 'Needs an action by the owner (settings, accounts, UI)' },
  'owner-decision': { color: C.owner, description: 'Needs a decision by the owner' },
  'performance': { color: C.quality, description: 'Size and speed budgets' },
  'privacy': { color: C.security, description: 'Personal data and retention' },
  'process': { color: C.process, description: 'How the project works: backlog, reviews, workflow' },
  'prototype': { color: 'ededed', description: 'Throwaway spike under prototypes/' },
  'realtime': { color: C.platform, description: 'Realtime pool and sync-realtime kit' },
  'release': { color: C.infra, description: 'Releases, deploys and rollbacks' },
  'rendering': { color: C.game, description: 'Drawing the game' },
  'repo': { color: C.process, description: 'Repository settings, hygiene and policies' },
  'research': { color: 'bfdadc', description: 'Research report and Proposed ADR' },
  'rooms': { color: C.platform, description: 'Rooms, lobbies and seats' },
  'security': { color: C.security, description: 'Security hardening and secrets' },
  'sync-event': { color: C.platform, description: 'Event-driven sync kit' },
  'testing': { color: C.quality, description: 'Tests, harnesses and test gates' },
  'tooling': { color: C.process, description: 'Developer tooling' },
  'web': { color: C.platform, description: 'Platform web pages and UI' },
};

// ── Milestones ───────────────────────────────────────────────────────────

export const MILESTONE_ORDER = ['A', 'A12+', 'B', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'D1', 'D2', 'D3', 'D4', 'D5', 'F1', 'F2', 'F3', 'F4', 'F5'];

// A, A12+ and B have no "Delivers" column in the ROADMAP; their text is the
// section's own summary. C, D and F descriptions are read from the ROADMAP.
export const MILESTONE_DESCRIPTIONS = {
  'A': 'Foundation decisions: research reports and ADRs for architecture, stack, runtime, tooling and workflow, plus the remaining experiments.',
  'A12+': 'Repository readiness: line endings, secret scanning, GitHub settings baseline, dependency updates, license policy, contributing guide, minimal docs and secrets CI. All done before Phase B starts.',
  'B': 'Bootstrap: monorepo skeleton, tooling, CI, infrastructure as code, environments and a walking skeleton shipped PR → preview → staging → production with a passing deploy-mid-game test; plus the Phase B checks and agent tooling.',
};

// Task → milestone when the ROADMAP's task columns do not name it.
export const MILESTONE_OVERRIDES = {
  'task-108': 'C1', // task-107 step 3.7: Platform and site epic, milestone C1
};

// ── Epics ────────────────────────────────────────────────────────────────

export const EPICS = [
  { key: 'epic:foundation', title: 'Foundation and repository readiness', milestones: ['A', 'A12+'], roadmap: ['phase-a--foundation-decisions', 'a12-repository-readiness'],
    scope: 'The remaining Phase A work: the backlog migration, the repository-readiness tasks (A12–A18) and the optional experiments (player-hosted rooms, Rust/WebAssembly spike).' },
  { key: 'epic:bootstrap', title: 'Bootstrap (Phase B)', milestones: ['B'], roadmap: ['phase-b--bootstrap'],
    scope: 'The walking skeleton (a `Task` under this epic, not the epic itself) and the Phase B checks and agent tooling, each blocked by the walking skeleton because they need its pnpm toolchain and `ci.yml`.' },
  { key: 'epic:platform-site', title: 'Platform and site (C1)', milestones: ['C1'], roadmap: ['phase-c--platform-core'],
    scope: 'Platform shell, identity and game contract: UI kit, locale routing, browser identity and nickname, catalog, player settings, contract v1 and conformance kit; the Spec Kit trial; the global refinement and the platform refinement.' },
  { key: 'epic:rooms', title: 'Room platform (C2–C6)', milestones: ['C2', 'C3', 'C4', 'C5', 'C6'], roadmap: ['phase-c--platform-core'],
    scope: 'Rooms, starting and capacity, reconnect and seat hold, releases that never drop a game, round flow and the `sync-event` kit.' },
  { key: 'epic:first-game', title: 'First game (Phase D)', milestones: ['D1', 'D2', 'D3', 'D4', 'D5'], roadmap: ['phase-d--first-game'],
    scope: 'The original co-op puzzle platformer: design with the owner, engine, mechanics, client and platform integration, content and launch.' },
  { key: 'epic:second-game', title: 'Second game (Phase F)', milestones: ['F1', 'F2', 'F3', 'F4', 'F5'], roadmap: ['phase-f--second-game'],
    scope: 'The original team word-explaining party game: design with the owner, word content, rules as a pure core, platform integration and client, bots, audit and launch.' },
];

export const EPIC_BY_MILESTONE = {
  'A': 'epic:foundation', 'A12+': 'epic:foundation', 'B': 'epic:bootstrap', 'C1': 'epic:platform-site',
  'C2': 'epic:rooms', 'C3': 'epic:rooms', 'C4': 'epic:rooms', 'C5': 'epic:rooms', 'C6': 'epic:rooms',
  'D1': 'epic:first-game', 'D2': 'epic:first-game', 'D3': 'epic:first-game', 'D4': 'epic:first-game', 'D5': 'epic:first-game',
  'F1': 'epic:second-game', 'F2': 'epic:second-game', 'F3': 'epic:second-game', 'F4': 'epic:second-game', 'F5': 'epic:second-game',
};

// ── Types ────────────────────────────────────────────────────────────────

// Rule (ADR-0009 §1, task-107 step 3.4): `Feature` for player-visible
// behaviour in phases C, D, F; `Task` for research, decisions, design,
// content and everything else. Labels that force `Task`:
export const TASK_TYPE_LABELS = ['research', 'owner-decision', 'design', 'content'];
// Phase C/D/F tasks the rule would call `Feature` but that are not
// player-visible behaviour (decided by agent 2026-12-06, owner to confirm).
export const TYPE_OVERRIDES = {
  'task-45': ['Task', 'game contract code and conformance kit: developer-facing'],
  'task-51': ['Task', 'rate limits and fuzzing: hardening, no new player behaviour'],
  'task-59': ['Task', 'N-1 suite and rollback drill: release tests'],
  'task-61': ['Task', 'sync-event kit proven with a hidden fixture game: platform plumbing'],
  'task-66': ['Task', 'determinism and replay harness: test tooling'],
  'task-67': ['Task', 'runtime level format: engine data format'],
  'task-71': ['Task', 'input and snapshot codecs: wire format'],
  'task-76': ['Task', 'registering the game on the realtime pool: integration plumbing'],
  'task-83': ['Task', 'bots in release smoke: release tests'],
  'task-93': ['Task', 'registering the word game on the standard pool: integration plumbing'],
  'task-98': ['Task', 'word-game bots in CI: release tests'],
};

// ── Priorities (task-107 step 3.7) ──────────────────────────────────────

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => `task-${a + i}`);
export const PRIORITIES = {
  p0: ['task-107'],
  p1: [...range(21, 27), 'task-102', 'task-103'],
  p2: ['task-12', 'task-100', 'task-101', 'task-104', 'task-105', 'task-106', 'refine:global', 'refine:platform', 'refine:first-game', 'refine:second-game'],
  p3: [...range(40, 99), 'task-108', 'task-15', 'task-16'],
};

// ── Refinement issues (task-107 step 3.6) ────────────────────────────────

export const REFINEMENTS = [
  { key: 'refine:global', title: 'Global refinement: platform, site and both games', epic: 'epic:platform-site', milestone: 'C1',
    goal: 'Walk through the platform, the site and both games with the owner before any of them is built: confirm scope against `docs/VISION.md`, order the milestones, and list what each detailed refinement must settle. The owner\'s rule is "refine before building".' },
  { key: 'refine:platform', title: 'Detailed refinement: platform and site', epic: 'epic:platform-site', milestone: 'C1',
    goal: 'Refine the Phase C platform and site tasks with the owner: check every task\'s goal and acceptance criteria, split or merge tasks, and settle open questions before the first platform task starts.' },
  { key: 'refine:first-game', title: 'Detailed refinement: first game', epic: 'epic:first-game', milestone: 'D1',
    goal: 'Refine the Phase D tasks of the first game with the owner: check every task\'s goal and acceptance criteria, split or merge tasks, and settle open questions before the design document starts.' },
  { key: 'refine:second-game', title: 'Detailed refinement: second game', epic: 'epic:second-game', milestone: 'F1',
    goal: 'Refine the Phase F tasks of the second game with the owner: check every task\'s goal and acceptance criteria, split or merge tasks, and settle open questions before the design document starts.' },
];

// ── Added blocked-by edges (task-107 step 3.5) ───────────────────────────

export const ADDED_EDGES = [
  ...['task-100', 'task-101', 'task-102', 'task-103', 'task-104', 'task-105', 'task-106'].map((from) => ({ from, to: 'task-12', reason: 'needs the pnpm toolchain and ci.yml from the walking skeleton (ADR-0009 §1)' })),
  { from: 'task-40', to: 'refine:platform', reason: 'refine before building (owner)' },
  { from: 'task-45', to: 'refine:platform', reason: 'refine before building (owner)' },
  { from: 'task-62', to: 'refine:first-game', reason: 'refine before building (owner)' },
  { from: 'task-66', to: 'refine:first-game', reason: 'refine before building (owner); also gates task-67, which depends only on task-66 (review r1, owner to approve)' },
  { from: 'task-108', to: 'refine:platform', reason: 'refine before building (owner): the Spec Kit trial runs on the first platform feature (review r1, owner to approve)' },
  { from: 'task-85', to: 'refine:second-game', reason: 'refine before building (owner)' },
  { from: 'refine:platform', to: 'refine:global', reason: 'detailed refinement after the global one' },
  { from: 'refine:first-game', to: 'refine:global', reason: 'detailed refinement after the global one' },
  { from: 'refine:second-game', to: 'refine:global', reason: 'detailed refinement after the global one' },
];

// ── Project views (ADR-0009 §5) ──────────────────────────────────────────
// The API sets name, layout, filter and visible fields only (create/update
// ProjectV2View inputs, schema introspection 2026-12-06); grouping, the board
// column field and the roadmap's date field are set in the UI.
export const PROJECT_VIEWS = [
  { name: 'Board', layout: 'BOARD_LAYOUT', ui: 'column field: Status' },
  { name: 'By epic', layout: 'TABLE_LAYOUT', ui: 'group by: Parent issue' },
  { name: 'Roadmap', layout: 'ROADMAP_LAYOUT', ui: 'dates and markers: Milestone' },
  { name: 'In flight', layout: 'TABLE_LAYOUT', fields: ['Title', 'Assignees', 'Linked pull requests', 'Status'], filter: 'is:open assignee:*', ui: 'group by: Assignees (filter is:open assignee:* set by the run)' },
];

// ── Limits checked by the dry run (task-107 step 3.8) ────────────────────
export const LIMITS = { bodyChars: 65536, childrenPerEpic: 100, edgesPerRelation: 50 };
