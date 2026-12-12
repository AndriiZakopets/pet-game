# Git workflow: how-to

Commands for the workflow in [ADR-0003](adr/0003-git-workflow.md) (Accepted 2026-12-06). Background and scenarios: [research 007](research/007-git-workflow.md).

`.github/workflows/ci.yml` runs the PR checks and `.github/workflows/release.yml` releases `main` (staging on every merge, production on a Release PR; [docs/runbooks/release-and-rollback.md](runbooks/release-and-rollback.md) → Pipeline). Per-PR previews in nonprod (`ci.yml` → `preview`, removed on close by `preview-cleanup.yml`) are on: switched off in [#202](https://github.com/AndriiZakopets/pet-game/issues/202) to save Actions minutes, on again since the repository went public ([#216](https://github.com/AndriiZakopets/pet-game/issues/216)); `ci.yml`'s header says how to switch them. Fork PRs never get one.

## Once per clone

```sh
git config core.hooksPath .githooks   # guards main (ADR-0008), scans for secrets, checks commit messages, format and lint; needs gitleaks and node_modules (README → Setup)
git config user.email <id>+<login>@users.noreply.github.com   # your GitHub noreply address; the pre-commit hook refuses any other author email (#239)
git config rerere.enabled true        # replays conflict resolutions on repeated rebases
```

## Start a topic

```sh
git fetch origin
gh issue develop 123 --name feat/123-walking-skeleton --base main --checkout   # <type>/<N>-<slug>, N = issue number: feat, fix, docs, chore, refactor, test, ci, revert
# ... commit (Conventional Commits; the commit-msg hook adds "Refs: #123") ...
git push
gh pr create --base main --draft --title "feat(web): show the room code"   # the title becomes the squash commit; the body says Closes #N
```

`gh issue develop` links the branch to the issue: it shows in the issue's Development panel, and so does the PR opened from it. A linked PR closes the issue when it merges, so a PR that should leave the issue open (`Refs #N`) is unlinked before it is opened (`open-pr`). The `commit-msg` hook names the issue in every commit on a `<type>/<N>-<slug>` branch, so the commits show on the issue's timeline (#168).

Dependabot opens its own monthly update PRs from `dependabot/<ecosystem>/...` branches; they keep their own bodies and need no issue (ADR-0020).

Once the PR is ready (or a draft labelled `preview` or `do-not-merge`), it gets a preview environment when it changes the web shell or a room server: a Hosting channel `pr-<n>` and a `room-standard` revision tagged `pr-<n>`, redeployed on every push, checked by the deploy smoke and `apps/web/e2e-preview/` in Chromium, with the URLs in one PR comment. Dependabot PRs get none. Mark it ready with `gh pr ready` when done.

## Cook

Keep pushing to the topic branch; the preview redeploys. Stay current with `main`:

```sh
git fetch origin
git rebase origin/main
git push --force-with-lease          # allowed on topic branches; blocked on main by the hooks
```

To test two unmerged topics together (throw-away integration branch, never merged, never a base for work):

```sh
git fetch origin
git switch -c try/room-code+lobby origin/main
git merge --no-ff origin/feat/room-code   # one topic at a time: a multi-branch (octopus) merge aborts on conflicts
git merge --no-ff origin/feat/lobby
git push -u origin HEAD
gh pr create --base main --draft --label do-not-merge --title "try: room code + lobby (do not merge)"
# ... test on its preview ...
gh pr close --delete-branch
```

To refresh it after either topic changed, rebuild it rather than patch it: `git switch -C try/room-code+lobby origin/main`, merge both topics again, `git push --force-with-lease`.

## Graduate

```sh
git fetch origin && git rebase origin/main && git push --force-with-lease
gh pr checks                          # CI green
```

After the independent review loop (`docs/standards/ai-agents.md` → Review and merge, ADR-0021), the agent (or the orchestrator) runs the merge checklist in Review and merge 5 and merges with **squash** on the reviewed head (`gh pr merge <n> --squash --match-head-commit <sha>`); the branch is deleted on merge. `main` then deploys to staging (`release.yml`).

## Release

release-please keeps a Release PR (`chore(main): release X.Y.Z`) open with the next version and `CHANGELOG.md`. When staging looks good, the owner merges it:

```sh
gh pr list --label "autorelease: pending"
gh pr merge <number> --squash
```

Before merging, approve the Release PR's held `ci` and `pr` runs (GitHub waits for approval on a bot's pull request); ignoring them is safe, the release gate still waits for the push run ([runbook](runbooks/release-and-rollback.md) → "A Release PR's checks wait for approval").

That creates tag `vX.Y.Z` and a GitHub Release; the same push-to-`main` run of `release.yml` finds the tag at its commit and promotes the staged builds to production. If that promotion failed, a manual run retries it once staging is green at the tag commit or its parent:

```sh
gh workflow run release.yml --ref main
```

## Hotfix

Same as a topic, then release at once:

```sh
git fetch origin
gh issue develop 321 --name fix/321-rejoin-after-drain --base main --checkout   # 321 = the Bug issue
# ... fix + regression test ...
git push
gh pr create --base main --title "fix(room): keep the seat when rejoining after a drain"
# after review: squash merge, wait for staging, merge the Release PR
```

If production is broken right now, roll back first by digest (`docs/runbooks/release-and-rollback.md`), then fix.

## Revert a merged or released topic

```sh
git fetch origin
gh issue develop 322 --name revert/322-room-code --base main --checkout   # 322 = the issue that asks for the revert
git revert <squash-commit-sha>
git push
gh pr create --base main --title "revert: feat(web): show the room code"
```

Check `docs/standards/live-compatibility.md` first if the topic changed the protocol or a stored shape.

## Rebuild `next`

There is no long-lived `next` (ADR-0003). Its role is played by `main` on staging; "rebuilding" applies only to `try/*` branches (see Cook).
