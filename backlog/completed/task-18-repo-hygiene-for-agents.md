---
id: task-18
title: Repository hygiene for AI agents — glossary, ADR-0014 status, stale branches
status: Done
phase: A
labels: [chore, docs, ai]
dependencies: []
created: 2026-12-05
---

## Goal

Fix the small gaps found in a repository review on 2026-12-05 that make AI agents less accurate, before Phase B adds code.

## Context

- `AGENTS.md` (map of documents)
- `docs/adr/0014-functional-core-imperative-shell.md`, `docs/adr/README.md`
- `docs/adr/0005-netcode-model.md`, `docs/adr/0017-platform-room-runtime.md` (where most domain terms come from)
- Larger agent-setup topics stay in task-6 (AI dev framework) and task-11 (rules and checks).

## Deliverables

- `docs/GLOSSARY.md`: one line per domain term, with a link to where it is defined. At least: room, room record, member, player, spectator, seat, seat hold, host, safe point, Starting, Intermission, draining, hand-off, host pool (standard, realtime), sync kit (event, realtime), game definition, `playerId`, identity token, `simVersion`, `gameProtocol`, `build`, input delay, snapshot, keyframe. Terms to avoid (synonyms) listed next to the preferred one.
- A pointer to the glossary in `AGENTS.md`.
- ADR-0014 decided by the owner: `Accepted`, or changed. Every standard already treats it as a non-negotiable, while its status is still `Proposed`.
- Merged local branches removed (`feat/task-1-netcode`, `feat/task-2-stack`, `chore/task-14-teardown`, `feat/task-13-room-runtime` once merged). Done in task-17 (2026-12-05).

## Acceptance criteria

- [x] `docs/GLOSSARY.md` exists, every term links to its defining ADR, standard or report, and `AGENTS.md` points to it. (Evidence: `docs/GLOSSARY.md`, 28 entries covering every required term; each line ends with a link to ADR-0005, ADR-0007, ADR-0017, VISION, `live-compatibility.md` or `security-privacy.md`, all checked to exist; `AGENTS.md` → Map, `docs/GLOSSARY.md` line.)
- [x] ADR-0014's status reflects the owner's verdict, and `docs/adr/README.md` matches. (Evidence: `docs/adr/0014-functional-core-imperative-shell.md` → Status `Accepted (2026-12-06)`, Owner's verdict; `docs/adr/README.md` row 0014 `Accepted`.)
- [x] `git branch --merged main` lists only `main`. (Done in task-17: the four merged branches were deleted before the first push.)

## Notes

- Keep the glossary short; it is loaded by agents often.
- The doc-drift check for the glossary (terms used but not defined) can be added in task-11. (task-11, 2026-12-06: specified as a warning-only check in task-102, item 10.)

### Work log (2026-12-06, agent)

**Glossary.** Every definition was checked against its source: ADR-0017 (rooms, members, seats, lifecycle, identity, versions, kits, game contract), ADR-0007 (its amendments to ADR-0017: manifest/definition split, VM started at realtime lobby creation, 90 s start timeout, `RoomHandoff` claim path, drain by manifest, lineages), ADR-0005 (input delay, snapshots, keyframe, `simVersion`), VISION (game categories), `live-compatibility.md` and `security-privacy.md`. Added beyond the required list: room code, the state machine line, realtime/event-driven game, lineage and release manifest, `protocol`. "Player" keeps both meanings found in the sources (a seated member in a room; the person behind a `playerId` elsewhere).

**Decided by agent (2026-12-06), owner to confirm:**
- The "Avoid" synonyms are the agent's choice; the sources define the preferred terms but do not list synonyms. Two come from the sources: "seat token" (ADR-0017 revision 1, replaced by the browser identity) and "checkpoint" (ADR-0017's replaced "crash checkpoints").
- "host" is reserved for the room role; machines are "host pool", "process" or "VM". Research 013 says "realtime host" for the VM; it is a historical report and stays as written.
- Format: one bullet per term grouped under five short headings, file-level links (no anchors, so links survive heading edits).

**Open owner question — ADR-0014 status (criterion 2 left unchecked; ADR not changed):**
- Options: (a) Accept as is; (b) amend, then accept; (c) reject.
- Recommendation: (b) light amendment, or (a). The decision itself is already followed everywhere (engineering standard, ADR-0017's pure `room-core` and kits, AGENTS.md non-negotiables). Its text is stale in small ways: the note "ADRs 0005–0013 are reserved for foundation tasks 1–10" no longer matches `docs/adr/README.md` (0009–0013 for tasks 5–10), and "tool choices are made in task-2 and task-11" should name what ADR-0006 already chose. Amending those lines before acceptance keeps the record accurate; accepting as is is also safe.

**Stale branches (nothing deleted):**
- `git branch -r --merged origin/main` (after `git fetch origin`): only `origin/HEAD -> origin/main` and `origin/main`. No stale remote branches.
- Local `feat/task-4-code-hosting-ci` (9308d61, the merge of PR #3) is merged but checked out in worktree `C:/Users/zakih/.t3/worktrees/pet-game/feat-task-4-code-hostin-569f8588d2b4a876`. Once that thread is closed the owner can run `git worktree remove C:/Users/zakih/.t3/worktrees/pet-game/feat-task-4-code-hostin-569f8588d2b4a876` and `git branch -d feat/task-4-code-hosting-ci`.
- `git branch --merged main` today also lists the topic branches of tonight's parallel threads (all at e8154c9, no commits yet) and nine `t3/*` branches at e8154c9 not checked out anywhere (`t3/backlog-tooling-research`, `t3/finalize-git-workflow`, `t3/observability-security-cost-plan`, `t3/plan-foundation-gaps`, `t3/plan-post-skeleton-dev-backlog`, `t3/task-18-repo-hygiene-glossary`, `t3/task-6-ai-dev-framework`, `t3/task-8-environments-testing`, `t3/task-9-mcp-automation`). They are empty starting branches created by the thread tool; the owner can delete them with `git branch -d` after the threads finish. Criterion 3 was true when task-17 closed and is left checked.

**Docs sweep:**
- `git grep -n -i -E "seat token|checkpoint|game session|sync model"` (living docs): only ADR-0017's owner-verdict log (history, unchanged) and ROADMAP's "sync model" in A1b and Phase C (plain English, not an avoided term; unchanged).
- `git grep -n -i -E "session|match|lobby"` in AGENTS.md, VISION and standards: VISION lines 5 and 11 say "session" for a room; `i18n.md` rule 5 and `security-privacy.md` rule 1 say "session" in its web sense. Left unchanged here: VISION is the owner's scope document and this PR adds no decisions. Candidate for the glossary drift check in task-11.
- `git grep -n "GLOSSARY"`: AGENTS.md Map, this task, ROADMAP A0b row.
- ROADMAP A0b row updated to "In Progress — glossary done; ADR-0014 awaits the owner". `docs/adr/README.md` unchanged (ADR-0014 status unchanged).

### Owner's verdict and close (2026-12-06)

- ADR-0014: option (b), amend then accept. Fixed before acceptance: the reservation note now points to `docs/adr/README.md` instead of "ADRs 0005–0013 are reserved for foundation tasks 1–10"; the tool line now names ADR-0006's choices (fast-check, StrykerJS, with Vitest), ADR-0011's placement and task-11 for thresholds and lint rules, instead of "made in task-2 and task-11". Status `Accepted (2026-12-06)`.
- No follow-ups to copy: ADR-0014 has no follow-up list; its lint-rule note already points to task-11, which covers it.
- Criteria: glossary and branches were already checked; the ADR-0014 criterion is now checked. Task closed and moved to `backlog/completed/`.

**Docs sweep (2026-12-06):** `git grep -n -E "0014|ADR-0014"` → `docs/adr/README.md` row updated to Accepted; ROADMAP A0b → "Done — glossary (`docs/GLOSSARY.md`); ADR-0014 Accepted"; standards and AGENTS.md cite FCIS as a non-negotiable without a status (unchanged). `git grep -n -i "task-2 and task-11"`: no hit left in living docs. `git grep -n "task-18-repo-hygiene"`: ROADMAP link updated to `backlog/completed/`.
