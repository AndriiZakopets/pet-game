---
id: task-99
title: Audit accessibility, play-test the word game with friends and launch it
status: To Do
phase: F
labels: [game, word-game, a11y, launch, owner-decision]
dependencies: [task-86, task-89, task-90, task-96, task-97, task-98]
created: 2026-12-06
---

## Goal

Before the word game appears in the production catalog: audit its HTML UI against WCAG 2.2 AA and the games baseline with evidence, play-test it with the owner's friends on staging (once over a voice call, once in the same room), fix or file what the play test finds, measure the running cost, and unhide the catalog entry through a normal release.

## Context

- `docs/standards/accessibility.md` (Platform UI and Games baseline, Verification)
- `docs/VISION.md` (quality bar, budget)
- `docs/runbooks/release-and-rollback.md`
- `docs/adr/0017-platform-room-runtime.md` → Revisit if (Cloud Run instance time for event-driven rooms above about $3 a month)

## Deliverables

- Accessibility checklist in the design document with evidence per item: axe results, keyboard walkthrough, screen-reader pass (NVDA on Windows at least), zoom and reflow, colour-independence, timing adjustments (task-96), reduced motion
- Play-test plan and report: at least one remote session of 6+ players over a voice call and one same-room session; clarity of rules, turn length, fairness of marking, word quality (words flagged during play feed a pack fix), bugs; each finding becomes a fix or a task
- Cost measurement for the play-test period (Cloud Run instance time, Firestore writes), extrapolated to a month
- The production catalog entry unhidden through a normal release

## Acceptance criteria

- [ ] Every accessibility checklist item has evidence (file, test name or screenshot), including a screen-reader run through a whole turn.
- [ ] Both play tests happened; the owner's verdict and findings are recorded, and every finding is fixed or filed as a task.
- [ ] Measured monthly cost at the expected usage keeps everything except the AI subscription within $10/month (VISION; up to $15 only with the owner's approval in a PR) (numbers in Notes).
- [ ] WHEN a visitor opens the production catalog THE SYSTEM SHALL list the game under its chosen name in both locales and let a group create, join and play it end to end (production smoke after the release).
