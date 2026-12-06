---
id: task-84
title: Audit the game accessibility baseline, play-test with friends and launch
status: To Do
phase: D
labels: [game, a11y, launch, owner-decision]
dependencies: [task-78, task-79, task-81, task-82, task-83]
created: 2026-12-06
---

## Goal

Before the first game appears in the production catalog, check every item of the game accessibility baseline with evidence, run a play test with the owner's friends on staging, fix or file what it finds, measure the running cost, and then unhide the catalog entry in production through the pipeline.

## Context

- `docs/standards/accessibility.md` → Games baseline and Verification
- `docs/VISION.md` (quality bar, budget)
- `docs/adr/0005-netcode-model.md` → Revisit if (input lag, region, egress)
- `docs/runbooks/release-and-rollback.md`

## Deliverables

- Baseline checklist in the design document with evidence per item (flash check, remapping, colourblind screenshots, reduced motion, visual cues, step away, HTML HUD)
- Play-test plan and report: at least one room with 4+ players on staging; feel, lag, confusing levels, bugs; each finding becomes a fix or a task
- Cost measurement for the play-test period (VM hours, egress, Cloud Run, Firestore), extrapolated to a month
- The production catalog entry unhidden through a normal release

## Acceptance criteria

- [ ] Every game baseline item has evidence (file, test name or screenshot) in the checklist.
- [ ] The play test happened with at least 4 players; the owner's verdict and findings are recorded, and every finding is fixed or filed as a task.
- [ ] Measured monthly cost at the expected usage keeps everything except the AI subscription within $10/month (VISION; up to $15 only with the owner's approval in a PR) (numbers in Notes).
- [ ] WHEN a visitor opens the production catalog THE SYSTEM SHALL list the game and let a group create, join and play it end to end (production smoke after the release).

## Notes

- Record the checklist evidence, play-test report, cost numbers and production smoke result here.
- Findings that are not launch blockers become new tasks rather than delaying launch.
