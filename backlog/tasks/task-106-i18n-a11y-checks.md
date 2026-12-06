---
id: task-106
title: Build the i18n catalog checks and the accessibility and pseudo-locale e2e checks
status: To Do
phase: B
labels: [i18n, accessibility, testing, phase-b]
dependencies: [task-11]
created: 2026-12-06
---

## Goal

Automate what can be automated in `i18n.md` and `accessibility.md`: catalog consistency, plural categories, pseudo-locale passes, axe on every route and theme, reflow, reduced motion, live regions and key remapping. Part of the Phase B bootstrap (task-12 epic); the e2e pieces plug into ADR-0011's e2e job.

## Context

- `docs/standards/i18n.md` → Tools, Verification; `docs/standards/accessibility.md` → Verification.
- ADR-0011 (Accepted 2026-12-06): e2e Chromium on the PR preview, Firefox and WebKit on staging, `en-XA` and `xx-LS`, the axe tag set, the keyboard walkthrough, the probe game.
- ADR-0006: FormatJS, `formatjs verify`, `@axe-core/playwright`.
- axe-core tags: https://github.com/dequelabs/axe-core/blob/develop/doc/API.md

## Deliverables

- `pnpm check:i18n`: `formatjs verify --missing-keys --extra-keys --structural-equality` per package; unused-key check (IDs referenced in code vs catalog); plural-category check (`uk`: `one`, `few`, `many`, `other`; `en`: `one`, `other`); namespace check (IDs start with the package's namespace).
- A unit test that renders every countable `uk` message for 1, 2, 5, 11, 21 and 1.5.
- Pseudo-locale builds `en-XA` and `xx-LS` in dev and non-production builds only.
- e2e specs: `en-XA` pass (visible text without pseudo markers outside `translate="no"` fails); `xx-LS` pass at 320 CSS px (no overflow, no horizontal scroll); axe on every route × `uk`, `en` × light, dark with the tag set; reduced-motion emulation; live-region assertions for player joined, game starting and errors; rebinding a game action and using it.
- A shared Playwright fixture that fails on any axe violation and allows only single-element exclusions with a task id.

## Acceptance criteria

- [ ] WHEN a key exists in `uk` but not `en`, or a `uk` plural lacks `few` or `many`, THE `check:i18n` job SHALL fail naming the key (fixture tests).
- [ ] WHEN a component renders a hard-coded string, THE `en-XA` e2e pass SHALL fail naming the text (demonstrated).
- [ ] WHEN a page has an axe violation at the configured tags, THE e2e job SHALL fail (demonstrated).
- [ ] Runtime of the added e2e specs recorded against ADR-0011's minutes estimate.
- [ ] Docs sweep recorded.

## Notes

- Where e2e runs comes from ADR-0011 (Accepted 2026-12-06).
- The `translate="no"` allowlist was decided by task-11 (decided by agent, 2026-12-06; confirmed by the owner 2026-12-06).
