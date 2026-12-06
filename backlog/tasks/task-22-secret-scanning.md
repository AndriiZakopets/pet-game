---
id: task-22
title: Scan for secrets before every commit and push, without paid GitHub features
status: To Do
phase: A
labels: [security, repo]
dependencies: []
created: 2026-12-06
---

## Goal

Stop a secret from ever reaching the repository. `security-privacy.md` requires secret scanning, but nothing runs it today: the only scan was a one-off `gitleaks` run before the first push (task-17). Add a local guard now, while the repository is still docs-only, and specify the CI scan that task-12 (or task-27) wires in.

## Context

- `docs/standards/security-privacy.md` → "Secrets and supply chain" and "Verification" ("Dependency and secret scanning run in CI").
- `backlog/completed/task-17-github-remote.md` → Notes: gitleaks 8.30.1 installed on the owner's machine with winget; `gitleaks git --log-opts="--all" -v --redact .` found no leaks.
- `docs/adr/0008-code-hosting-ci.md`: GitHub Free, private repository, hooks in `.githooks/`, never `--no-verify`.
- `.githooks/pre-commit`, `.githooks/pre-push` (the scan joins these hooks, it does not replace the `main` guard).
- `.gitignore` already ignores `.env*`, `*.pem`, `*-key.json`, `service-account*.json`.

## Deliverables

- `.gitleaks.toml` (or the chosen tool's config) with the default rules plus any allowlist the existing history needs, each allowlist entry with a reason.
- `.githooks/pre-commit` scans staged changes; `.githooks/pre-push` scans the commits being pushed. Behaviour when the scanner is not installed is decided and documented (recommendation: fail with the install command on the owner's machine; warn and continue in a sandbox that cannot install it, so the CI scan is the backstop).
- A short spec for the CI job (tool, version pinned, full history on pushes to `main`, diff only on pull requests, expected runtime in minutes) written into this task's Notes for task-27 or task-12 to implement.
- README → Setup and AGENTS.md → Commands list the scanner as a prerequisite in one line each.

## Acceptance criteria

- [ ] Report in Notes, from primary sources with access dates: whether GitHub secret scanning and push protection are available for a private repository on GitHub Free, and the price of GitHub Secret Protection if not.
- [ ] WHEN a staged file contains a test secret (e.g. a fake AWS key pattern) THE pre-commit hook SHALL block the commit and print how to remove it (command output in Notes, test secret not committed).
- [ ] WHEN the staged changes contain no secrets THE hook SHALL add less than 2 seconds to a commit on the owner's machine (measured, in Notes).
- [ ] A full-history scan of `origin/main` with the new config reports no leaks (output in Notes).
- [ ] The `main` guard in both hooks still works (re-run the checks recorded in task-4 / ADR-0008).
- [ ] Docs sweep recorded in Notes.

## Notes

- Starting hypothesis: gitleaks (MIT, single binary, already installed). Compare briefly with at least two alternatives (e.g. TruffleHog, detect-secrets) on install footprint on Windows and in Linux sandboxes, speed and false-positive rate.
- Owner action: none expected (gitleaks is installed already). If the comparison picks another tool, the owner installs it on each machine they use.
- task-12 may move `.githooks/` into the chosen hook runner (ADR-0008); the scan moves with it.
