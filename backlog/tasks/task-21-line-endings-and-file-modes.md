---
id: task-21
title: Complete the line-ending, binary-file and file-mode policy for a Windows dev machine
status: To Do
phase: A
labels: [chore, repo]
dependencies: []
created: 2026-12-06
---

## Goal

Make sure files keep the right line endings, binary files are never altered, and shell scripts stay executable when the owner works on Windows and agents work in Linux sandboxes and CI, before Phase B adds many file types.

## Context

- `.gitattributes` (`* text=auto eol=lf` plus seven binary extensions) and `.editorconfig` (LF, UTF-8) already exist.
- `git ls-files --eol` on 2026-12-06: all 136 tracked files are `i/lf w/lf`; `core.autocrlf` is `false` on the owner's machine.
- `git ls-files -s` on 2026-12-06: the `.githooks/*` files are mode `100755`, but the prototype shell scripts (`prototypes/*/deploy/*.sh`) are `100644`. On Windows `core.fileMode` is usually `false`, so a new script loses its executable bit unless it is set with `git update-index --chmod=+x`.
- ADR-0006 (stack: Vite, PixiJS, fonts and audio assets to come), ADR-0015 (one monorepo), `docs/VISION.md` (Windows dev machine, cloud agent sandboxes).
- task-8 owns local dev environments (Windows, Dev Containers); this task covers only repository files.

## Deliverables

- `.gitattributes` extended: every binary type the stack will use is marked `binary` (at least images `*.gif *.ico *.jpeg *.avif`, fonts `*.ttf *.otf *.woff`, media `*.mp4 *.webm *.flac`, archives `*.zip *.gz *.tgz`, `*.pdf`, `*.glb`); Windows-only scripts (`*.cmd *.bat`) get `eol=crlf`; `*.sh` and files under `.githooks/` stay LF. `*.svg` stays text (diffable).
- A short "Line endings and file modes" section in an existing doc (README → Setup, or the contributing guide from task-26 if it exists by then): what the repository enforces, that `core.autocrlf` should be `false` (or unset) with this `.gitattributes`, and how to mark a new script executable from Windows.
- Shell scripts that are meant to be run directly are tracked as `100755`.
- A recorded decision on Git LFS: either "not now" with the trigger that reopens it (e.g. the first binary asset over 1 MB, or assets over N MB in total), or a proposal handed to a new task. Check GitHub's current LFS free quota from the primary source (unverified here).

## Acceptance criteria

- [ ] `git ls-files --eol` shows no `i/crlf` and no `i/mixed` entries (command output in Notes).
- [ ] `git check-attr -a` on one sample path per new extension shows `binary` (or `eol=crlf` for `*.cmd`), output in Notes.
- [ ] `git add --renormalize .` followed by `git status` produces no changes (output in Notes).
- [ ] Every `*.sh` that the docs tell people to run directly is `100755` in `git ls-files -s`, or the docs call it with `sh <file>` instead.
- [ ] The LFS decision and its trigger are written in the deliverable doc section, with the source URL and access date for the quota.
- [ ] Docs sweep recorded in Notes.

## Notes

- Decided by agent (2026-12-06), owner to confirm: this is a chore, not an ADR. Git LFS adoption, if it is ever chosen, is costly to reverse (history and quota), so that would get its own ADR.
- `.editorconfig` already sets `trim_trailing_whitespace = false` for Markdown; keep it.
