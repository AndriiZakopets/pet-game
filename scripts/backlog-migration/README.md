# Backlog migration (task-107)

One-off script that moved the open tasks in `backlog/tasks/` to GitHub Issues (ADR-0009 revision 1). **It ran on 2026-12-06** (task-107, #27): 625 writes, exit 0, issues #21–#109, Project `pet-game` (user project 1); `mapping.json` is the record. Kept as history with its plan and mapping until the owner deletes the folder (decided by agent 2026-12-06, owner to confirm). Do not run `--apply` again: it would find everything done, but there is nothing left to migrate.

Plain Node (24, no dependencies) instead of POSIX `sh` + `jq`: `jq` is not installed on the owner's Windows machine and there is no pnpm toolchain yet (task-12); Node ships with both. Decided by agent (2026-12-06), owner to confirm.

## Files

| File | What |
|---|---|
| `config.mjs` | Every static decision: labels, milestones, epics, type rule and overrides, priorities, refinement issues, added edges, project views, limits. |
| `plan.mjs` | Functional core: snapshot in, plan out; body rewriting; checks; Markdown rendering. No I/O. |
| `migrate.mjs` | Shell: reads the snapshot with `git`, writes the plan (dry run) or executes it with `gh` (apply). |
| `plan.test.mjs` | Tests for parsing and body rewriting. |
| `test/apply.test.mjs`, `test/fake-gh.mjs` | Tests of the apply path against a fake `gh` that keeps state in a JSON file. |
| `plan.md`, `plan.json` | Dry-run output for the owner's review. `--apply` executes `plan.json` as committed. |
| `mapping.json` | Written by `--apply` only: issue number per key and every finished step, so a rerun resumes. |

## Commands

```sh
node scripts/backlog-migration/migrate.mjs --snapshot <sha>   # dry run (default): git only, no API call; exits 1 if a check fails
node --test scripts/backlog-migration/plan.test.mjs scripts/backlog-migration/test/apply.test.mjs
node scripts/backlog-migration/migrate.mjs --apply             # ONLY after the owner approved plan.md
```

## What `--apply` does

Preflight: `gh` has the `project` scope, every planned issue type exists, and `backlog/tasks/` and `docs/ROADMAP.md` on `origin/main` still equal the snapshot (`--allow-stale` skips that). Then seven steps, each recorded in `mapping.json` as it finishes:

1. Labels: rename `accessibility` → `a11y` and `documentation` → `docs` (or create the target when the source is missing), delete `bug` and `enhancement`, create the rest.
2. Milestones.
3. Issues: find issues of an earlier run by their hidden `<!-- backlog-migration: <key> -->` marker, then create the missing ones with title, body, milestone and labels.
4. Metadata, for every issue (new or found again): `gh issue view --json issueType,parent,milestone,labels`, then one `gh issue edit` for whatever is missing. Type and parent are set here and not by `gh issue create`, because `gh` sets them in a second request after the issue exists; an interruption between the two would otherwise leave an issue without them.
5. Bodies: `task-M` → `#X`.
6. Blocked-by links: one `gh issue edit --add-blocked-by a,b,…` per blocked issue for the links it still lacks.
7. Project: find it (also among closed projects) or create it, link it to the repository, `item-add` every issue, rename the default "View 1" to the first view, create the other views, set the "In flight" filter `is:open assignee:*` with `updateProjectV2View`.

Every repository command passes `-R <owner>/<repo>`; `BACKLOG_MIGRATION_OWNER` and `BACKLOG_MIGRATION_REPO` override the defaults (the tests use them).

## Pacing and run length

GitHub's secondary limits on content creation are not published exactly (task-107 Notes), so the run paces by **writes**, not by `gh` calls: each call is counted as the writes it makes (create 1, metadata edit 1 per field, `--add-blocked-by` 1 per blocker, `item-add` 1, a view mutation 1). It keeps about one write per 1.1 s (`BACKLOG_MIGRATION_PACE_MS`) and at most 450 writes per rolling hour (`BACKLOG_MIGRATION_HOURLY_CAP`), pausing until the hour rolls. A call failing with "secondary rate limit", "submitted too quickly" or "abuse" waits 60 s, 120 s, … (`BACKLOG_MIGRATION_RETRY_MS`) and retries up to five times; any other error stops the run, and running `--apply` again resumes.

The current plan makes about 625 writes (labels 48, milestones 19, issues 89, metadata 172, bodies 66, blocked-by 135, project 96), so expect **about 70 minutes**: roughly 9 minutes of writes, a pause until the first hour ends, then the rest. Interrupting is safe.

## Body rewriting

- Relative links → `https://github.com/AndriiZakopets/pet-game/blob/main/<path>`; links to open task files → the issue reference.
- `task-M` of an open task → `#X` (step 5); of a completed task → a link to its file in `backlog/completed/`. Ranges such as `task-21…27` become an explicit list (`#a, #b, …`), since issue numbers need not be consecutive. Code spans, fenced code and file paths are left alone.
- Footer: `Migrated from backlog/tasks/task-N-slug.md at <sha>; created <date>.` with a link to the file at the snapshot commit.

## Limits

- The project view mutations take name, layout, filter and visible fields only (`CreateProjectV2ViewInput`, `UpdateProjectV2ViewInput`, schema introspection 2026-12-06), so grouping, the board's column field and the roadmap's milestone markers are set by the owner in the UI; `plan.md` → Project lists them. Auto-add is also an owner step in the UI (task-107 step 1.4).
- The apply path is tested only against `test/fake-gh.mjs`. It was not rehearsed against a real throwaway repository, because creating repositories on the owner's account is not allowed; the first real run is the migration itself, which is why it is resumable and checks metadata on every issue.
