# Contributing

A one-person pet project. The rules live in [AGENTS.md](AGENTS.md) and the documents it maps; this page only points to them. When the two disagree, AGENTS.md wins. AI agents follow AGENTS.md directly.

- **Set up:** the one-time steps in [README.md → Setup](README.md#setup) (git hooks that guard `main`, and your GitHub noreply commit address; never `--no-verify`).
- **Pick a task:** tasks are GitHub Issues; conventions and the next-task command are in [backlog/README.md](backlog/README.md).
- **Branch and commit:** `<type>/<N>-<slug>` from `origin/main`, [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/); commands in [docs/git-workflow.md](docs/git-workflow.md).
- **Pull request:** `gh pr create --base main`, title a Conventional Commit (it becomes the squash commit on `main`). The body uses every heading of [`.github/pull_request_template.md`](.github/pull_request_template.md); `gh pr create --body` skips the template, so whoever passes the body writes the headings.
- **Language:** English in the repository; Ukrainian only in locale files ([ADR-0002](docs/adr/0002-repository-language.md)).
- **Decisions:** [docs/adr/](docs/adr/); standards: [docs/standards/](docs/standards/).
- **Licensing:** proprietary, all rights reserved ([`LICENSE`](LICENSE)), no contributor agreement; dependency and asset license rules in [README.md → Licensing](README.md#licensing).
- **Security problems:** tell the owner directly, not in an issue.
