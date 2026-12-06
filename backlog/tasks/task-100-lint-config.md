---
id: task-100
title: Configure oxlint and oxfmt with core purity and package-boundary rules
status: To Do
phase: B
labels: [tooling, lint, phase-b]
dependencies: [task-11]
created: 2026-12-06
---

## Goal

Turn the lint rules in the standards into one root oxlint configuration and an oxfmt setup, so core purity, package boundaries, accessibility and i18n rules fail the build instead of relying on review. Part of the Phase B bootstrap (task-12 epic); needs the monorepo skeleton.

## Context

- `docs/standards/engineering.md` → Core paths, Purity rules for core paths, Package boundaries, Lint and format, Enforcement.
- `docs/standards/accessibility.md` → Verification (jsx-a11y), `docs/standards/i18n.md` → Verification (formatjs rules), `docs/standards/security-privacy.md` (`react/no-danger`).
- ADR-0006 (oxlint `--type-aware`, oxfmt pinned, `types: []`, JS plugins alpha), ADR-0007 and ADR-0017 (package layout), ADR-0014, ADR-0011 (core paths; Proposed).
- oxlint config: https://oxc.rs/docs/guide/usage/linter/config.html; rules: https://oxc.rs/docs/guide/usage/linter/rules.html; formatjs linter: https://formatjs.github.io/docs/tooling/linter

## Deliverables

- Root oxlint config with:
  - categories `correctness` and `suspicious` at error; plugins `typescript`, `react`, `jsx-a11y`, `import`, `vitest`, `promise`;
  - all 36 `jsx-a11y` rules oxlint implements (2026-12-06) at error on `apps/web/**` and `games/*/client/**`;
  - `react/no-danger` at error;
  - `vitest/no-focused-tests` at error and `vitest/no-disabled-tests` at warn everywhere;
  - `overrides` for each core-path glob: `no-restricted-imports` (Node built-ins and `node:*`, `react`, `react-dom`, `pixi.js`, `ws`, `node-datachannel`, `zod`, `apps/*`, game `client`/`manifest`/`definition`), `no-restricted-globals` (the list in engineering.md), `no-restricted-properties` for `Math.random` and each implementation-approximated `Math` function;
  - `overrides` implementing the package-boundary table in engineering.md with `no-restricted-imports` `patterns` (`group` globs);
  - `eslint-plugin-formatjs` through `jsPlugins` with `no-literal-string-in-jsx`, `enforce-plural-rules` (`uk`: `one`, `few`, `many`, `other`), `enforce-placeholders`, `no-multiple-plurals`, `no-offset`. Fallback if oxlint JS plugins break: a small ESLint pass without type information for these rules only (ADR-0006).
- A check that core packages' `package.json` `dependencies` contain only `workspace:` core packages (or allowlisted entries with a reason).
- A check that inline disables carry a reason and that `.skip`/`.fixme` tests name a task.
- oxfmt with the version pinned exactly; `pnpm format` and `pnpm lint` scripts.
- Fixture files proving each rule fires, run in CI.

## Acceptance criteria

- [ ] WHEN a file under a core path imports `node:fs`, `react` or `zod`, or reads `Date.now()`, `Math.random()` or `Math.sin()`, THE lint job SHALL fail naming the rule (fixture test).
- [ ] WHEN a `games/<id>/manifest` file imports from the same game's `core`, or any package other than `apps/room-server-realtime` imports `transport-webrtc`, THE lint job SHALL fail (fixture test).
- [ ] WHEN JSX contains a hard-coded user-facing string or `dangerouslySetInnerHTML`, THE lint job SHALL fail (fixture test).
- [ ] WHEN a test uses `.only`, THE lint job SHALL fail (fixture test).
- [ ] `oxfmt --check` and `oxlint --type-aware` pass on the skeleton; run times recorded in Notes.
- [ ] engineering.md → Enforcement rows for this task point at the real config paths; docs sweep recorded.

## Notes

- Verified 2026-12-06 on https://oxc.rs/docs/guide/usage/linter/rules.html: `no-restricted-imports` (with `patterns` `group` globs), `no-restricted-globals`, `no-restricted-properties` (`{"object": "Math", "property": "sin"}`), `react/no-danger`, `vitest/no-focused-tests`, `vitest/no-disabled-tests`, 36 `jsx-a11y` rules. oxlint has no `no-restricted-syntax`.
- Unverified: the exact list of implementation-approximated `Math` functions was written from the ECMAScript spec's "Function Properties of the Math Object" (21.3.2) without a successful fetch; re-check it there. `**` (Number::exponentiate) is implementation-approximated (verified, spec 6.1.6.1.3).
- If `no-restricted-imports` patterns cannot express a boundary, use dependency-cruiser for boundaries (ADR-0006 named it as optional).
- Rests on ADR-0011 (Proposed) for the core-path list; revisit if the owner changes it.
- ADR-0013 (Accepted 2026-12-06) asks task-11 for a lint or review rule against log calls in tick and message hot paths; add it here (for example `no-console` plus a logger ban on hot-path globs) if that ADR is accepted.
