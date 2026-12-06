# pet-game

A browser platform of casual online games for friends. Pick a game, create a session, share a code, play — no sign-up required.

First game: an original co-op puzzle platformer (up to ~8 players per room).

**Status:** foundation stage — decisions are being made, no application code yet.

- Product scope and constraints: [docs/VISION.md](docs/VISION.md)
- Plan: [docs/ROADMAP.md](docs/ROADMAP.md)
- Decisions: [docs/adr/](docs/adr/)
- Tasks: [GitHub Issues](https://github.com/AndriiZakopets/pet-game/issues) and the [pet-game Project](https://github.com/users/AndriiZakopets/projects/1); conventions in [backlog/README.md](backlog/README.md)
- Rules for AI agents (and humans): [AGENTS.md](AGENTS.md)
- How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md); report a vulnerability privately: [SECURITY.md](SECURITY.md)
- Repository: [github.com/AndriiZakopets/pet-game](https://github.com/AndriiZakopets/pet-game) (private); changes reach `main` through pull requests

## Setup

After cloning, enable the repository's git hooks once:

```sh
git config core.hooksPath .githooks
```

They block commits, local merges and pushes on `main`, so every change goes through a topic branch and a pull request (`gh pr create`). See [ADR-0008](docs/adr/0008-code-hosting-ci.md).

AI agents get their MCP servers from [`.mcp.json`](.mcp.json) (chosen in [ADR-0012](docs/adr/0012-mcp-automation.md)). The GitHub server needs a fine-grained token for this repository in the `GITHUB_MCP_PAT` environment variable; nothing secret is committed. If `GITHUB_MCP_PAT` is unset, Claude Code warns and sends the literal `${GITHUB_MCP_PAT}`; the `github` server fails to connect ("Authorization header is badly formatted") while the other servers still work. Set it before starting the agent (fine-grained PAT, permissions in ADR-0012 → Identities).
