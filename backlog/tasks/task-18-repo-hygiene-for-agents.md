---
id: task-18
title: Repository hygiene for AI agents — glossary, ADR-0014 status, stale branches
status: To Do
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

- [ ] `docs/GLOSSARY.md` exists, every term links to its defining ADR, standard or report, and `AGENTS.md` points to it.
- [ ] ADR-0014's status reflects the owner's verdict, and `docs/adr/README.md` matches.
- [x] `git branch --merged main` lists only `main`. (Done in task-17: the four merged branches were deleted before the first push.)

## Notes

- Keep the glossary short; it is loaded by agents often.
- The doc-drift check for the glossary (terms used but not defined) can be added in task-11.
