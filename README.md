# pet-game

A browser platform of casual online games for friends. Pick a game, create a session, share a code, play — no sign-up required.

First game: an original co-op puzzle platformer (up to ~8 players per room).

**Status:** foundation stage — decisions are being made, no application code yet.

- Product scope and constraints: [docs/VISION.md](docs/VISION.md)
- Plan: [docs/ROADMAP.md](docs/ROADMAP.md)
- Decisions: [docs/adr/](docs/adr/)
- Tasks: [GitHub Issues](https://github.com/AndriiZakopets/pet-game/issues) and the [pet-game Project](https://github.com/users/AndriiZakopets/projects/1); conventions in [backlog/README.md](backlog/README.md)
- Rules for AI agents (and humans): [AGENTS.md](AGENTS.md)
- How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md)
- Repository: [github.com/AndriiZakopets/pet-game](https://github.com/AndriiZakopets/pet-game) (private); changes reach `main` through pull requests

## Setup

After cloning, enable the repository's git hooks once:

```sh
git config core.hooksPath .githooks
```

They block commits, local merges and pushes on `main`, so every change goes through a topic branch and a pull request (`gh pr create`). See [ADR-0008](docs/adr/0008-code-hosting-ci.md).

Prerequisite: [gitleaks](https://github.com/gitleaks/gitleaks) 8.19 or later on `PATH` (Windows: `winget install --id Gitleaks.Gitleaks -e`, no admin rights; macOS: `brew install gitleaks`). The same hooks scan every commit and push for secrets with it and refuse to run without it ([#32](https://github.com/AndriiZakopets/pet-game/issues/32)).

### Line endings and file modes

The owner works on Windows; agents and CI work on Linux. The repository keeps files identical on both:

- **Line endings.** [`.gitattributes`](.gitattributes) stores every text file with LF and checks it out with LF, Windows included. Shell scripts (`*.sh`, `.githooks/*`) are always LF; Windows-only scripts (`*.cmd`, `*.bat`) are checked out with CRLF. [`.editorconfig`](.editorconfig) makes editors write UTF-8 with the same line endings. Leave `core.autocrlf` at `false` or unset (`git config core.autocrlf false`): the `eol` rules in `.gitattributes` take precedence over it, so `true` adds nothing here and only makes the setup harder to reason about.
- **Binary files.** Every binary type the stack uses (images, fonts, audio, video, `*.glb`, `*.pdf`, archives) is marked `binary` in `.gitattributes`: never converted, never text-diffed, never merged line by line. `*.svg` stays text so it can be diffed. Adding a new binary type means adding a line to `.gitattributes`; keep file extensions lower case, because Linux matches attribute patterns case-sensitively.
- **Executable scripts.** Every `*.sh` and every `.githooks/` file is tracked as executable (mode `100755`). On Windows `core.fileMode` is `false`, so Git stores a new script as `100644`. Mark it before committing: `git add --chmod=+x path/to/script.sh` (for a file already tracked: `git update-index --chmod=+x path/to/script.sh`), then check with `git ls-files -s path/to/script.sh`.
- **Check:** `sh scripts/check-file-policy.sh` fails on CRLF or mixed line endings in the index, a binary file of a type `.gitattributes` does not list, a script that is not executable, or a reached Git LFS trigger. Its tests: `sh scripts/check-file-policy.test.sh`. CI runs both once [#100](https://github.com/AndriiZakopets/pet-game/issues/100) lands.
- **Git LFS: not now** (decided in [#31](https://github.com/AndriiZakopets/pet-game/issues/31) on 2026-12-06, confirmed with these thresholds by the owner 2026-12-07). Binary files are committed to Git directly. GitHub Free includes 10 GiB of LFS storage and 10 GiB of LFS bandwidth per month; with a $0 budget, LFS is blocked for the rest of the month once a quota runs out, and every CI checkout of LFS files counts against the bandwidth ([GitHub Docs: Git LFS billing](https://docs.github.com/en/billing/concepts/product-billing/git-lfs), accessed 2026-12-06). Without LFS, GitHub warns on files over 50 MiB, blocks files over 100 MiB and recommends keeping a repository under 1 GB ([GitHub Docs: About large files on GitHub](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github), accessed 2026-12-06). **Trigger that reopens the decision:** the first binary file over 5 MiB, or binary files in the current tree over 200 MiB in total (history keeps replaced versions, so also check `git count-objects -vH` against GitHub's 1 GB recommendation when binaries change often); `scripts/check-file-policy.sh` fails when either is reached. Adopting LFS rewrites history and uses a metered quota, so it gets its own ADR.

AI agents get their MCP servers from [`.mcp.json`](.mcp.json) (chosen in [ADR-0012](docs/adr/0012-mcp-automation.md)). The GitHub server needs a fine-grained token for this repository in the `GITHUB_MCP_PAT` environment variable; nothing secret is committed. If `GITHUB_MCP_PAT` is unset, Claude Code warns and sends the literal `${GITHUB_MCP_PAT}`; the `github` server fails to connect ("Authorization header is badly formatted") while the other servers still work. Set it before starting the agent (fine-grained PAT, permissions in ADR-0012 → Identities).
