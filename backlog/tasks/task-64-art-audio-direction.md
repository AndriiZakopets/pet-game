---
id: task-64
title: Decide the art and audio direction and the asset pipeline
status: To Do
phase: D
labels: [game, research, owner-decision, content, a11y]
dependencies: [task-62]
created: 2026-12-06
---

## Goal

Pick a visual style, a palette and an audio direction the owner likes that a solo developer working through agents can actually produce for $0, that meet the game accessibility baseline (colourblind-safe, shapes and patterns not just colour, no flashing), and that stay original. Decide the asset pipeline: source formats, sprite atlas, audio formats, licence tracking.

## Context

- `docs/standards/accessibility.md` → Games baseline 1, 3, 5
- `docs/VISION.md` (budget: free first)
- `docs/adr/0006-stack.md` → Game client (PixiJS 8 as a pure renderer)
- `docs/research/README.md` (report format)

## Deliverables

- `docs/research/064-art-audio-direction.md` (numbered after this task, per `docs/research/README.md`) with 2–3 visual styles shown as mock frames, palette checks for protanopia, deuteranopia and tritanopia, audio options (sound effects only vs with music; CC0 libraries vs generated vs owner-made), production effort per option
- A Proposed ADR-0018 (reserved for this task) for the asset pipeline: formats, atlas tool, folder layout under `games/<id>/client/assets`, `LICENSES.md` per asset folder, size budget for the game bundle
- Owner's choice recorded in the design document

## Acceptance criteria

- [ ] Each style option shows 8 player characters distinguishable by shape or pattern in a greyscale render (image in the report).
- [ ] The chosen palette passes a colourblind simulation check (tool and result in the report).
- [ ] Every proposed source of assets has a licence that allows use in this project, recorded in the report.
- [ ] The ADR is `Proposed`; the owner's decision is recorded.

## Notes

Recommendation (decided by agent (2026-12-06), owner to confirm): flat vector shapes drawn as SVG and rasterised into one atlas at build time; each player a distinct silhouette plus pattern plus colour; sound effects from CC0 libraries or a procedural sound-effect generator, no music at launch.
