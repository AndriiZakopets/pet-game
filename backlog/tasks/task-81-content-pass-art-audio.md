---
id: task-81
title: Produce the launch art and sound with the owner
status: To Do
phase: D
labels: [game, content, owner-decision, a11y]
dependencies: [task-63, task-64, task-77, task-80]
created: 2026-12-06
---

## Goal

Replace placeholders with the launch art and sound in the direction the owner chose: characters, tiles, objects, backgrounds, the catalog image, the title treatment and the sound effects. The owner reviews and approves each set; every asset is original or properly licensed.

## Context

- task-64 (style, palette, pipeline, licences), task-63 (name)
- `docs/standards/accessibility.md` → Games baseline 1, 3, 5
- AGENTS.md → Conventions (original content only)

## Deliverables

- Assets under `games/<id>/client/assets` per the pipeline ADR, with `LICENSES.md` per folder
- Catalog image with localized `alt`; title treatment
- Owner approval per set (characters, world, objects, sounds) recorded in Notes with dates
- Bundle size measured against the pipeline ADR's budget

## Acceptance criteria

- [ ] Every asset file is listed in a `LICENSES.md` with its source and licence, or marked as made for this project.
- [ ] The greyscale and colourblind checks of task-77 pass again with the final art (screenshots in Notes).
- [ ] The owner approved each set (dates in Notes).
- [ ] The game bundle stays within the pipeline ADR's size budget (build output in Notes).

## Notes

- Split into an art task and a sound task if either is bigger than one focused chat.
