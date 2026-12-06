---
id: task-11
title: Finalize AI rules and stack-specific standards
status: Done
phase: A
labels: [ai, process]
dependencies: [task-2, task-6, task-8]
created: 2026-12-05
---

## Goal

Turn the principles in `AGENTS.md` and `docs/standards/` into concrete, stack-specific rules backed by automated checks, using current best practices from primary sources.

## Context

- `AGENTS.md`, `docs/standards/*`
- ADRs from task-2, task-6, task-8

## Deliverables

- Updated `AGENTS.md` (still short; commands section filled once Phase B exists)
- Updated standards files with concrete tools, lint rules, budgets (e.g. bundle KB)
- Skills/hooks defined by the task-6 ADR, created or specified as Phase B tasks

## Acceptance criteria

- [x] Every rule is either enforced by a tool (lint, typecheck, test, CI check, hook) or explicitly marked as review-only. — Each standard now ends in an enforcement table (rule → check → where → status): `docs/standards/ai-agents.md` → Enforcement, `engineering.md` → Enforcement, `i18n.md` → Verification, `accessibility.md` → Verification (platform UI and game baseline), `security-privacy.md` → Verification, `live-compatibility.md` → Verification. Checks that need the toolchain point at task-100–106 or task-12.
- [x] Sources listed for the best-practice claims (official framework docs, style guides). — "Sources" sections with URLs and access date 2026-12-06 in `ai-agents.md`, `engineering.md`, `i18n.md`, `accessibility.md`; facts verified by two source-fetching subagents (list below). One item marked unverified (the ECMAScript `Math` list).
- [x] `AGENTS.md` stays lean: anything only some tasks need lives behind a pointer. — `AGENTS.md`: 55 lines, 5,353 bytes (`wc -l -c AGENTS.md`), under the 120-line / 8 KB budget in `ai-agents.md`; added only a skills map line, a pointer to `ai-agents.md` and the PR title/body rule. Procedures live in `.claude/skills/`.
- [x] Coverage thresholds and mutation-testing scope set; lint forbids I/O and framework imports in core packages (ADR-0014). — `engineering.md` → Core paths (globs), Purity rules, Package boundaries, Testing 3–4 (100/100/100, branches ≥ 95%, `perFile`; Stryker `high 90, low 80, break 80`, incremental on PRs, weekly `--force`). Lint config specified in `backlog/tasks/task-100-lint-config.md`, gates in `task-101-coverage-mutation-gates.md`.
- [x] Doc-drift checks defined: broken links, commands in docs that no longer exist, PR template with "docs touched" section. — `engineering.md` → Documentation stays current rule 7; `backlog/tasks/task-102-docs-drift-checks.md`; `.github/pull_request_template.md` with "Docs touched" and "Sweep".
- [x] Owner has reviewed the result. — owner, chat 2026-12-06 ("the owner has reviewed the foundation results").

## Notes

- From ADR-0007 (Accepted 2026-12-06): lint rule: a game's `manifest` never imports its `core`; only `apps/room-server-realtime` imports `transport-webrtc`. Wire-size budget checks for `sync-realtime` (`engineering.md` → Netcode).
- From task-6 (ADR-0010, then Proposed; Accepted 2026-12-06): the skills, subagents, hooks and checks to create are listed in ADR-0010 section 4, split into "Now" (create here) and "Phase B" (specify as tasks under task-12). Recheck against the owner's verdict before closing.
- From ADR-0011 (Accepted 2026-12-06, task-8): core-path globs and the I/O lint rule; coverage (core: 100% lines, functions, statements, branches ≥ 95%) and mutation (Stryker `break: 80`, `high: 90`, incremental on PRs, full `--force` weekly) thresholds, which task-11 may raise; the jsx-a11y and formatjs rule lists; the pseudo-locale (`en-XA`, `xx-LS`) allowlist; the flaky-test rule (Playwright `retries: 1` in CI only, a pass on retry gets a task); review-only marking of the game accessibility baseline. Where each check runs: ADR-0011 → "Which checks run where". These are already written into the standards and task-100, task-101 and task-106 with the same values; ADR-0011 is no longer Proposed, so the "rests on ADR-0011 (Proposed)" marks were updated in the acceptance PR.

### Rests on ADRs, all now Accepted (2026-12-06)

This work was drafted on ADR-0010, ADR-0011 and ADR-0003's final draft while they were Proposed. All are now **Accepted**: ADR-0011 and ADR-0012 earlier on 2026-12-06 (their follow-ups are copied above), ADR-0003, ADR-0009 and ADR-0010 on 2026-12-06 in the PR that closes this task, ADR-0013 on 2026-12-06 (PR #12). Re-check against the verdicts (skill `accept-adr`, step 4): ADR-0010 was accepted as drafted plus a Spec Kit trial on the first Phase C feature (task-108), which changes nothing here until the owner decides keep or drop; ADR-0003 was accepted with squash only and the Release PR gate, which is what `docs/standards/ai-agents.md` → Branches and pull requests already says; ADR-0009 changes the task format, which task-107 switches. The "Rests on Proposed ADRs" note in `ai-agents.md` was rewritten accordingly.

### What was done

- **Now items from ADR-0010 section 4:** skills `work-task`, `write-spec`, `research-report`, `docs-sweep`, `review-change`, `open-pr`, `accept-adr` (`.claude/skills/`); subagents `reviewer`, `source-fetcher` (`.claude/agents/`); Claude Code hooks in `.claude/settings.json`: `PreToolUse` guard (`.claude/hooks/guard-bash.sh`, with `guard-bash.test.sh`) and `SessionStart` (`session-start.sh`); PR template `.github/pull_request_template.md`; AGENTS.md map line for skills.
- **Standards:** new `docs/standards/ai-agents.md`; `engineering.md` (core paths, purity rules, package boundaries, lint and format, thresholds, flaky rule, drift checks, wire-size check, KB budgets, enforcement, sources); `i18n.md` (tools, message IDs, pseudo-locale allowlist, verification table, sources); `accessibility.md` (jsx-a11y, axe tags, platform and game tables, sources); `security-privacy.md` and `live-compatibility.md` (enforcement tables); `standards/README.md`.
- **Phase B items** specified as new tasks: task-100 (lint config), task-101 (coverage and mutation gates), task-102 (docs drift checks, instruction budget, skill lint, PR body), task-103 (commit-msg, PR title, pre-commit, hook runner), task-104 (shell KB and wire-size budgets), task-105 (Phase B agent hooks, `tdd-core`), task-106 (i18n catalog and accessibility e2e checks). Listed in ROADMAP → Phase B and task-12 Notes.
- **Evidence:** `sh .claude/hooks/guard-bash.test.sh` → "guard-bash: all 69 cases pass" (blocked and allowed cases, in throwaway repos on a topic branch and on `main`). `sh .claude/hooks/session-start.sh` → "Git branch: docs/task-11-ai-rules". The guard was live in this very session and blocked a heredoc whose text contained the bypass flag (a known, documented false positive). It also first blocked this PR's own push chained with `gh pr create --base main`; fixed by checking only the `git push` segment (up to `;`, `&`, `|`, a quote, a backtick or an escaped newline), with four regression cases.
- **Not done here, and why:** no ADR drafted: every choice in this task is a reversible configuration value or rule wording inside decisions already taken by ADR-0006/0010/0011 (decided by agent, owner to confirm). No `.mcp.json` checks or permission deny rules from ADR-0012 (Proposed): task-102 item 9 covers the token check if it is accepted; the deny rules wait for ADR-0012's verdict. (Later on 2026-12-06: ADR-0012 Accepted; its task-11 follow-ups are copied into Notes above.) No hot-path log rule from ADR-0013 (PR #12 Proposed): noted in task-100.

### Decided by agent (2026-12-06), confirmed by the owner (2026-12-06)

1. New standard file `docs/standards/ai-agents.md` for the agent rules instead of growing AGENTS.md.
2. Pure code in a mixed package lives under `src/core/`; core-path globs as in `engineering.md` → Core paths.
3. Core packages have no third-party runtime dependencies except allowlisted ones with a reason; `zod` is banned in core (it validates at the shell boundary, ADR-0006).
4. Shell budget, gzip: JavaScript ≤ 130 KB, CSS ≤ 20 KB, critical path ≤ 170 KB; game client ≤ 250 KB. Basis: the spike's ≈ 86 KB shell, web.dev's 170 KB baseline.
5. Wire-size check: an encoder-level egress projection with a 5% growth gate against a stored baseline.
6. Message IDs `<namespace>.<area>.<name>`, text only in catalogs; the pseudo-locale allowlist is the HTML attribute `translate="no"`.
7. Coverage and mutation thresholds kept at ADR-0011's starting values rather than raised.
8. Skipped tests must name a task; inline lint disables need a reason.
9. The `PreToolUse` guard also covers the PowerShell tool and blocks `git commit -n` and `core.hooksPath` changes (ADR-0010 named `--no-verify` and pushes to `main`).
10. The PR template combines ADR-0010's sections with task-26's (Summary, Task, How tested, Live-compatibility impact) plus "Merge order".
11. Hook runner hypothesis for task-103: lefthook.
12. Task numbers task-100–106 (range assigned by the orchestrator).

### Owner questions

1. **Branch coverage 95% → 100%?** Options: (a) keep 95% (ADR-0011's start); (b) 100% from day one; (c) raise after the first month of Phase C. Recommendation: (c), with real numbers in hand (task-101 Notes).
2. **`Stop` hook that runs affected checks before an agent ends its turn:** (a) ship it in task-105 if it stays under 60 s typical; (b) never, CI is enough; (c) always. Recommendation: (a); it costs subscription limits, so it is measured first.
3. **Shell KB budget** (decision 4): accept 130/20/170 KB gzip, or set another. Recommendation: accept; ADR-0006's revisit to Preact applies if React cannot meet it.

### Coordination

- **task-26:** PR #7 merged with task-26 already adapted: task-11 owns `.github/pull_request_template.md` (it has task-26's sections); task-26 keeps `CONTRIBUTING.md`, `SECURITY.md` and issue templates and links to the template.
- **task-27:** its `.github/workflows/docs.yml` (links, task and ADR consistency, secret scan) is the starting point for task-102; whichever lands first owns those checks and the other extends it.
- **Rebases:** conflicts with PR #9, #10 and #13 (this file's Notes, AGENTS.md, ROADMAP) were resolved on rebase on 2026-12-06 by keeping both sides.

### Sources verified (2026-12-06)

Two `source-fetcher`-style subagents read: Claude Code hooks, subagents, skills and best-practices pages; agentskills.io specification; oxlint config and rules pages (incl. `no-restricted-imports`, `no-restricted-properties`); Vitest coverage; StrykerJS configuration; Conventional Commits 1.0.0; commitlint getting started; GitHub PR template docs; `gh pr create` manual; lychee; size-limit; axe-core API; FormatJS linter; web.dev performance budgets; infrequently.org 2026 edition; Playwright test config and retries; lefthook README; pnpm motivation and settings. Unverified: the ECMAScript list of implementation-approximated `Math` functions (page not readable by the fetcher); `gh pr create` using the repository template automatically (not stated; skills tell agents to write the headings).

### Docs sweep

- `git grep -n -i "task-11"` (excluding completed tasks and research) → ADR-0006/0007/0014/0015/0017 follow-up lines: history in ADRs, left; `standards/README.md` intro rewritten; `engineering.md` lines 28, 40, 63 ("set in task-11") replaced with the values; task-18 line 38 annotated (glossary check → task-102 item 10); ROADMAP A11 row updated.
- `git grep -n -i "exact KB budget\|Exact thresholds\|defined in task-11"` → no hits left.
- `git grep -n -i "KB budget"` → ADR-0006 lines 196, 213, 226 (accepted ADR, history, left); new hits are this task's.
- `git grep -n -i "pull_request_template\|PR template"` → AGENTS.md, `engineering.md` rules 2 and 6, Change management: all point at the new file.
- `git grep -n "\.claude/"` → `.gitignore` ignores only `settings.local.json`, so `.claude/settings.json` is tracked as intended.
- ADR-0014 lines 24 and 29 still say thresholds and lint rules are "made in task-11": ADR-0014 is Proposed and its wording belongs to task-18's owner decision; left. (Fixed later on 2026-12-06: ADR-0014 amended and Accepted, task-18 closed.)
- Root `README.md`: no change needed (points to AGENTS.md).

### Review round 1 (2026-12-06)

An independent reviewer ran ~50 extra payloads against the guard. Fixed: (1) `git commit -n` detection ran past `&&`, `|`, `;` and quotes (false positives on `git log -n`, messages containing `-n`) and missed `git -C . commit -n`; (2) `git -c core.hookspath=/dev/null push origin main` bypassed both the guard and the git hooks (case-sensitive key, `-c`/`-C` hiding the push, quoted `"main"`); (3) on `main`, `git push -u origin HEAD` passed; (4) `--no-verify` matched anywhere in the payload, including the description. The guard is now a quote-aware tokenizer in awk over `tool_input.command` that parses git's global options and the `commit`, `push` and `config` arguments; every reproduced case is in `guard-bash.test.sh` (69 cases). Also: `work-task` creates the branch with `--no-track`; `open-pr`'s description names "Merge order"; a "Skills used" section was added to the PR template and `open-pr` (ADR-0010 counts skills named in PR bodies).

### Review round 2 (2026-12-06)

Fixed in `.claude/hooks/guard-bash.sh`, every case added to `guard-bash.test.sh` (91 cases): `$(...)` inside double quotes stays one word, so `git commit -m "$(cat <<'EOF' ... EOF)"` messages that mention `-n` or the bypass flag pass; read-only subcommands (`grep`, `log`, `show`, `diff`) and arguments after `--` are not checked for the bypass flag; a push of `HEAD` or without refspec from `main` passes when an earlier part of the command ran `git switch -c` / `git checkout -b`; `GIT_CONFIG_KEY_<n>=core.hooksPath` (any case, POSIX or PowerShell `$env:`) is blocked; for the PowerShell tool a backslash is literal (Windows paths). The header now states the known limits (heredoc bodies parsed; quoted `"$(...)"` and `bash -c` not inspected) and that the guard fails open.

### Owner decision (2026-12-06)

An agent verifies its change by running it in a real environment (local stack or PR preview; a browser through Playwright or Chrome DevTools MCP where UI is involved) whenever automated tests do not cover the behaviour, and records what it checked under "How it was tested". Added as `docs/standards/ai-agents.md` → Verifying a change (review-only; the template section's presence is checked by task-102's `pr-body` job), with matching guidance in the PR template and the `open-pr` skill.

From ADR-0013 (Accepted 2026-12-06):
- Lint or review rule against log calls in tick and message hot paths; a metric label allowlist (`env`, `pool`, `build`, `game`).
- From ADR-0012 (Accepted 2026-12-06, task-9): Claude Code permission rules that deny the branch-writing GitHub MCP tools (`mcp__github__merge_pull_request` and the rest of ADR-0012's excluded list) and any `gcloud` command that impersonates `deploy-*`; document `disabledMcpjsonServers` for collaborators; a check that `.mcp.json` contains no literal tokens. Not done in this task: on closing (2026-12-06) the deny rules and the `disabledMcpjsonServers` note moved to task-105 as deliverables and criteria; the `.mcp.json` token check is task-102 item 9.

### Closing (2026-12-06)

- Last criterion: the owner has reviewed the foundation results (owner, chat 2026-12-06). Owner questions take the recommended options: (1) branch coverage stays 95 %, raised after the first month of Phase C (task-101 Notes); (2) `Stop` hook only if under 60 s typical, measured first (task-105 Notes); (3) shell KB budget 130/20/170 KB gzip accepted. The decided-by-agent items above are confirmed, and their marks in `engineering.md` (core path), `i18n.md` (message IDs, `translate="no"`), task-104 and task-106 now say "confirmed by the owner 2026-12-06".
- From ADR-0003 (Accepted 2026-12-06): agent rules — rebase before merge, PR title as Conventional Commit, never merge `try/*`, one release per migration step. Already in `docs/standards/ai-agents.md` → Branches and pull requests, rules 3, 4, 6 and 7; nothing to add.
- From ADR-0010 (Accepted 2026-12-06): create the Now skills, two subagents, two Now hooks and the PR template; the AGENTS.md skills map line; specify the Phase B items as tasks; instruction budgets. All done by PR #16 (see "What was done" above): `.claude/skills/`, `.claude/agents/`, `.claude/settings.json`, `.github/pull_request_template.md`, task-100…106.

### Docs sweep (PR accepting ADR-0003, ADR-0009 and ADR-0010; budget change; closing task-5, 6, 7, 11)

Changed values: ADR-0003/0009/0010 `Proposed` → `Accepted`; "final draft"; the budget "≤ $30 including the AI subscription" → "AI subscription plus ≤ $10 for everything else (up to $15 with the owner's approval)"; the VAT contingency (C ≈ $6) removed; "owner creates the Project in the UI" → "the run creates it, the owner turns on auto-add"; "decided by agent …, owner to confirm" → confirmed; task paths `backlog/tasks/task-{5,6,7,11}-*` → `backlog/completed/`; new task-108.

- `git grep -n -E "ADR-00(03|09|10)[^|]{0,40}Proposed|Proposed[^|]{0,20}ADR-00(03|09|10)|final draft"` (excluding completed tasks and research) → fixed AGENTS.md, `docs/git-workflow.md`, `docs/standards/ai-agents.md` (note and rule 4), `open-pr` skill, `backlog/README.md`, ROADMAP A5/A6/A7/A11, task-12, task-102, task-103, task-105, task-26, task-107. Left: ADR-0003's own date and revision log (history); ADR-0011 line 73 and ADR-0012 lines 6 and 61 (bodies of accepted ADRs, history; what they say still holds).
- `git grep -n -E '[$]30|VAT|30/month|C ≈ [$]6|C = G ≈'` → fixed AGENTS.md, VISION, ADR-0010 (Context, section 6), ADR-0013 (r1: through an `Amended by ADR-0010` status line and short "(amended by ADR-0010)" pointers; its body otherwise as accepted), `research-report` skill, task-84, task-99; research 006 and 010 got dated owner answers. Left: ADR-0002, 0006, 0008, 0011 Context lines quoting the old VISION total (bodies of accepted ADRs, history); ADR-0007 `$30–39` (Memorystore price); `SIMULATE_DEACTIVATION` (false positive); completed tasks and research bodies (history). `.github/pull_request_template.md` and `docs/standards/` have no "$30".
- `git grep -n -E '[$]0–10|30 − '` → ADR-0005/0007/0011/0017 Context lines (accepted, history; $0–10 is still the infrastructure range).
- `git grep -n -i "created by the owner in the UI\|owner creates the Project"` → no hits left (ADR-0009 section 5 and Harder, task-107 deliverables, steps 1.4, 1.5, 4.5 and criterion updated).
- `git grep -n -E "tasks/task-(5|6|7|11)-"` → no hits after the moves (ROADMAP links point to `backlog/completed/`).
- `git grep -n -E "task-5 decides|If task-5 is not done|task-5 / ADR-0009 may|under task-12"` → task-26 lines 20 and 27 and task-102 line 18 fixed; ADR-0009 line 111 and ADR-0010 line 193 are follow-up text (history).
- `git grep -n -i "owner to confirm"` (excluding completed tasks and research) → confirmed in ADR-0009, ROADMAP (A12+ subsection, Phase F letter), `engineering.md`, `i18n.md`, task-104, task-106, task-107 (lines 56, 58). Left as rule text: skills `open-pr`, `research-report`, `work-task`, PR template, `ai-agents.md` line 71. Left in other open tasks (the owner confirmed all of them on 2026-12-06; listed in the PR instead of editing each): task-21, 23, 26, 27, 41, 42, 43, 44, 49, 50, 54, 61, 62, 63, 64, 65, 67, 73, 75, 76, 78, 83, 85, 86, 87, 88, 89, 90, 96.
- Glossary: topic branch, Release PR, product version added (ADR-0003 follow-up). AGENTS.md: 57 lines, 6,037 bytes (`wc -l -c`), under the 120-line / 8 KB budget.

### Review r1 of PR #19 (2026-12-06)

- Blocker: ADR-0012's task-11 follow-ups were not done here: the `permissions.deny` rules (GitHub MCP excluded tools, `gcloud` impersonating `deploy-*`) and the `disabledMcpjsonServers` note moved to task-105 as deliverables and acceptance criteria (note above updated); the `.mcp.json` token check stays task-102 item 9. Stale "if ADR-0012/0013 is accepted" conditions dropped in task-100 Notes, task-102 item 9 and `security-privacy.md` Verification.
- ADR-0010's task-9 follow-up (`PreToolUse` block on `tofu apply` and `gcloud` writes outside CI) is now a task-105 deliverable and criterion; task-105 Notes, task-12 and task-6 Closing point there.
- ADR-0013's accepted body restored to its `origin/main` text, with short "(amended by ADR-0010)" pointers on the four VAT lines; the budget change goes through ADR-0010's new `Changes` line and ADR-0013's status line `Amended by ADR-0010: budget input independent of the AI subscription; VAT contingency removed`; index row "Accepted; amended by 0011, 0010".
- task-107: delete-only wording (deliverables, step 6, criterion), step 1.3 "Not applicable (owner chose labels, 2026-12-06)", goal "P0 (ADR-0009 Accepted 2026-12-06)". task-26 "until task-107". ROADMAP A5a "(P0)". ADR-0012 status line: pointer that ADR-0009/0010 are Accepted and the Backlog.md migration was dropped.
- Sweep: `git grep -n "if ADR-001[0-3] is accepted\|frozen, per owner\|once ADR-0009\|if that ADR is accepted\|only if ADR-0012\|tracked in task-105 Notes"` → no hits. `git grep -n -i "if ADR-00[0-9][0-9] is accepted"` (living docs) → no hits.
