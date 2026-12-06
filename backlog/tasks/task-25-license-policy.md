---
id: task-25
title: Decide the project license and the third-party license policy
status: To Do
phase: A
labels: [research, legal, owner-decision]
dependencies: []
created: 2026-12-06
---

## Goal

The repository has no license. While it is private, that means "all rights reserved", which is fine, but three things still need a decision before code and assets arrive: what license (if any) the project's own code, docs and original assets carry; which third-party licenses dependencies, fonts, art and audio may have; and on what terms occasional collaborators contribute. ADR-0008 keeps "make the repository public" as a fallback, so the answer must hold if that ever happens.

## Context

- `docs/VISION.md` (occasional collaborators; private preferred, public acceptable; no monetization for now).
- `AGENTS.md` → Conventions: original content only (own name, art, audio, levels).
- `docs/adr/0008-code-hosting-ci.md` → "Revisit if" (public repository as an option).
- `docs/adr/0006-stack.md` (React, PixiJS, Vite, Node: all permissive licenses; verify).
- `docs/research/README.md` (how to write the report).

## Deliverables

- `docs/research/025-license-policy.md`
- A Proposed ADR (next free number in `docs/adr/` when the task starts; 0009–0013 and 0018–0019 are reserved, check open PRs for collisions).
- After the owner decides: `LICENSE` (or an explicit "All rights reserved" notice in README), a short "Licensing" section in the contributing guide (task-26) or README, and the dependency license allow list written so task-12 can enforce it in CI.
- A convention for crediting third-party assets (e.g. `games/<id>/assets/CREDITS.md` with source URL, author, license per file), for Phase D.

## Acceptance criteria

- [ ] Options for the project's own code and docs compared: no license (all rights reserved), a permissive license (MIT or Apache-2.0), a copyleft license (e.g. AGPL-3.0, relevant for a network service), source-available; with what each means if the repository later becomes public.
- [ ] Options for original game assets (art, audio, levels, name) compared separately from code (e.g. all rights reserved vs a Creative Commons license).
- [ ] Contributor terms compared: nothing, a Developer Certificate of Origin (`Signed-off-by`), a short contributor license agreement; with the agent-generated-code question noted (who holds rights in AI-assisted contributions — cite a primary source, or mark unverified).
- [ ] Third-party policy: allowed dependency licenses (allow list), forbidden ones and why, a CI tool to check them (name and cost), and rules for fonts, art and audio (license must allow commercial use and modification, attribution recorded).
- [ ] Every legal claim cites a primary source (license texts, SPDX, choosealicense.com, official guidance) with access date, or is marked unverified; the report states it is not legal advice.
- [ ] Proposed ADR drafted; **owner's choice** recorded.

## Notes

- **Owner decision required:** the license is the owner's call. Agent's starting recommendation (2026-12-06): keep code and assets "All rights reserved" while private, state it explicitly in README, use DCO sign-off for collaborators so a later relicense or open-sourcing stays possible, and allow only permissive dependency licenses (MIT, ISC, BSD-2/3, Apache-2.0, 0BSD, MPL-2.0 for unmodified files) plus OFL for fonts.
- No paid resource expected. A paid legal review is out of budget.
