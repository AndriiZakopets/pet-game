# Contributing

This guide is the entry point for people. The rules themselves live in [AGENTS.md](AGENTS.md) and the documents it maps; this page only points to them. When the two disagree, AGENTS.md wins; fix this page.

**AI agents follow [AGENTS.md](AGENTS.md)** (Claude Code loads it through `CLAUDE.md`), plus the skills in [`.claude/skills/`](.claude/skills/).

## Set up

Do the one-time setup in [README.md → Setup](README.md#setup): it enables the git hooks that guard `main` ([ADR-0008](docs/adr/0008-code-hosting-ci.md)). Never bypass them with `--no-verify`.

## Pick a task

Tasks are GitHub Issues ([ADR-0009](docs/adr/0009-backlog-tooling.md)). [backlog/README.md](backlog/README.md) has the issue conventions and the next-task command; AGENTS.md → "Working a task" says what to read first and when a task is done. Assigning yourself marks the issue In Progress. Ideas outside the task become new issues.

## Branch and commit

- Branch `<type>/<N>-<slug>` from `origin/main`, where `N` is the issue number; commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).
- Rebase onto `origin/main` before asking for a merge; never merge `main` into your branch.
- Commands for each step: [docs/git-workflow.md](docs/git-workflow.md) ([ADR-0003](docs/adr/0003-git-workflow.md)). Rules: [docs/standards/ai-agents.md → Branches and pull requests](docs/standards/ai-agents.md#branches-and-pull-requests).

## Open a pull request

- Open it with `gh pr create --base main`. Work reaches `main` only through a pull request, and only the owner merges (squash merge, so the PR title becomes the commit on `main`: write the title as a Conventional Commit).
- The body follows [`.github/pull_request_template.md`](.github/pull_request_template.md). GitHub fills it in when you open the PR in the browser; `gh pr create --body` or `--body-file` skips it, so anyone (agent or person) who passes the body must use every heading of the template, in order. The `open-pr` skill ([`.claude/skills/open-pr/SKILL.md`](.claude/skills/open-pr/SKILL.md)) is the checklist.
- A change updates every document that describes it, in the same PR ([docs/standards/engineering.md → Documentation stays current](docs/standards/engineering.md#documentation-stays-current)).
- An automated check of the PR body against the template is set by [#100](https://github.com/AndriiZakopets/pet-game/issues/100); until then the reviewer checks it.

## Language

The repository is in English: code, docs, commits, issues and pull requests. Ukrainian lives only in locale files ([ADR-0002](docs/adr/0002-repository-language.md); [docs/standards/i18n.md](docs/standards/i18n.md)).

## Where things live

- Decisions: [docs/adr/](docs/adr/) — a choice that is costly to reverse gets an ADR first.
- Standards and how each rule is checked: [docs/standards/](docs/standards/).
- Product scope and budget: [docs/VISION.md](docs/VISION.md); plan: [docs/ROADMAP.md](docs/ROADMAP.md); words to use: [docs/GLOSSARY.md](docs/GLOSSARY.md).

## Security problems

Report an unfixed vulnerability privately as [SECURITY.md](SECURITY.md) says, never in an issue or a pull request.
