# Backlog migration (task-107)

One-off script that moves the open tasks in `backlog/tasks/` to GitHub Issues (ADR-0009 revision 1). Kept or removed after the run as the owner decides (task-107 → Deliverables).

Plain Node (24, no dependencies) instead of POSIX `sh` + `jq`: `jq` is not installed on the owner's Windows machine and there is no pnpm toolchain yet (task-12); Node ships with both. Decided by agent (2026-12-06), owner to confirm.

## Files

| File | What |
|---|---|
| `config.mjs` | Every static decision: labels, milestones, epics, type rule and overrides, priorities, refinement issues, added edges, project views, limits. |
| `plan.mjs` | Functional core: snapshot in, plan out; body rewriting; checks; Markdown rendering. No I/O. |
| `migrate.mjs` | Shell: reads the snapshot with `git`, writes the plan (dry run) or executes it with `gh` (apply). |
| `plan.test.mjs` | Tests for parsing and body rewriting. |
| `plan.md`, `plan.json` | Dry-run output for the owner's review. `--apply` executes `plan.json` as committed. |
| `mapping.json` | Written by `--apply` only: issue number per key and every finished step, so a rerun resumes. |

## Commands

```sh
node scripts/backlog-migration/migrate.mjs --snapshot <sha>   # dry run (default): git only, no API call; exits 1 if a check fails
node --test scripts/backlog-migration/plan.test.mjs
node scripts/backlog-migration/migrate.mjs --apply             # ONLY after the owner approved plan.md
```

`--apply` checks first that `gh` has the `project` scope, that every planned issue type exists, and that `backlog/tasks/` and `docs/ROADMAP.md` on `origin/main` still equal the snapshot (`--allow-stale` skips that). Then, about one write per second: labels (rename, delete, create), milestones, epics and issues (`gh issue create --type --parent --milestone --label`), the second pass that rewrites `task-M` to `#X` in bodies, blocked-by links, and the Project (create, link, `item-add`, views). Each created issue carries a hidden `<!-- backlog-migration: <key> -->` marker, so a rerun also finds issues that `mapping.json` missed.

## Body rewriting

- Relative links → `https://github.com/AndriiZakopets/pet-game/blob/main/<path>`; links to open task files → the issue reference.
- `task-M` of an open task → `#X` (second pass); of a completed task → a link to its file in `backlog/completed/`. Ranges such as `task-100…106` rewrite both ends. Code spans, fenced code and file paths are left alone.
- Footer: `Migrated from backlog/tasks/task-N-slug.md at <sha>; created <date>.` with a link to the file at the snapshot commit.

## Limits of the API (checked 2026-12-06)

`createProjectV2View` takes only name, layout and visible fields (`CreateProjectV2ViewInput`, schema introspection), so grouping, the board column field and the roadmap's milestone markers are set by the owner in the UI; `plan.md` → Project lists them. Auto-add is also an owner step in the UI (task-107 step 1.4).
