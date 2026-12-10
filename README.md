# pet-game

A browser platform of casual online games for friends. Pick a game, create a session, share a code, play — no sign-up required.

First game: an original co-op puzzle platformer (up to ~8 players per room).

**Status:** foundation decisions (Phase A and A12+, 2026-12-07) and reference research (2026-12-08) done; Phase B, bootstrap ([#28](https://github.com/AndriiZakopets/pet-game/issues/28)), is in progress: the monorepo skeleton, CI checks, the platform web shell (`apps/web`) and rooms on the standard pool, run locally (create a room, join by code or invite link; [#138](https://github.com/AndriiZakopets/pet-game/issues/138)), and the probe squares on the realtime pool, run locally (start a room, it hands off to the realtime room server, two players jump on each other; [#139](https://github.com/AndriiZakopets/pet-game/issues/139)), exist.

- Product scope and constraints: [docs/VISION.md](docs/VISION.md)
- Plan: [docs/ROADMAP.md](docs/ROADMAP.md)
- Decisions: [docs/adr/](docs/adr/)
- Tasks: [GitHub Issues](https://github.com/AndriiZakopets/pet-game/issues) and the [pet-game Project](https://github.com/users/AndriiZakopets/projects/1); conventions in [backlog/README.md](backlog/README.md)
- Rules for AI agents (and humans): [AGENTS.md](AGENTS.md)
- How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md)
- Repository: [github.com/AndriiZakopets/pet-game](https://github.com/AndriiZakopets/pet-game) (private); changes reach `main` through pull requests

Copyright © Andrii Zakopets. All rights reserved: see [Licensing](#licensing).

## Setup

After cloning, enable the repository's git hooks once:

```sh
git config core.hooksPath .githooks
```

They block commits, local merge commits and pushes (including force-push and deletion) on `main`, so every change goes through a topic branch and a pull request (`gh pr create`); `git pull --ff-only` still works. Never bypass them with `--no-verify`. See [ADR-0008](docs/adr/0008-code-hosting-ci.md). They stay plain `sh` scripts, with no hook runner ([#101](https://github.com/AndriiZakopets/pet-game/issues/101)).

They also check your work before it lands ([#101](https://github.com/AndriiZakopets/pet-game/issues/101)): `commit-msg` rejects a message that is not a [Conventional Commit](https://www.conventionalcommits.org/en/v1.0.0/) (commitlint with [`commitlint.config.js`](commitlint.config.js); types `feat fix docs chore refactor test ci revert perf build`) and, on a `<type>/<N>-<slug>` branch, adds a `Refs: #N` trailer so the commit shows on the issue ([#168](https://github.com/AndriiZakopets/pet-game/issues/168)), and `pre-commit` runs `oxfmt --check` and `oxlint` on the staged files (it only checks; fix with `pnpm format`). Both use the tools in `node_modules`, so run `pnpm run setup` once first; without them the hooks block.

Prerequisite: [gitleaks](https://github.com/gitleaks/gitleaks) 8.19 or later on `PATH` (Windows: `winget install --id Gitleaks.Gitleaks -e`, no admin rights; macOS: `brew install gitleaks`). The same hooks (`pre-commit` and `pre-push`) scan every commit and push for secrets with it (rules in [`.gitleaks.toml`](.gitleaks.toml)) and block the commit or push without it ([#32](https://github.com/AndriiZakopets/pet-game/issues/32)). Hook tests: `sh .githooks/hooks.test.sh`.

For the docs checks (`sh scripts/checks/all.sh`, the same checks CI runs on every pull request in [`.github/workflows/ci.yml`](.github/workflows/ci.yml)): [lychee](https://github.com/lycheeverse/lychee) 0.24 or later (Windows: `winget install --id lycheeverse.lychee -e`; macOS: `brew install lychee`). Only the link check needs it ([#37](https://github.com/AndriiZakopets/pet-game/issues/37)).

For the infrastructure checks (`sh infra/check.sh`, the same script CI runs in `ci.yml` → `infra` when `infra/` changes): [OpenTofu](https://opentofu.org) 1.13.11 as `tofu` on `PATH`. Without admin rights: download `tofu_1.13.11_<os>_<arch>` from the [release page](https://github.com/opentofu/opentofu/releases/tag/v1.13.11), check it against `tofu_1.13.11_SHA256SUMS`, and put `tofu` (`tofu.exe` on Windows) in a directory on `PATH`, for example `~/.local/bin`. The checks need no Google Cloud login; the owner's one-time bootstrap does ([`docs/runbooks/infra-bootstrap.md`](docs/runbooks/infra-bootstrap.md)).

### Line endings and file modes

The owner works on Windows; agents and CI work on Linux. The repository keeps files identical on both:

- **Line endings.** [`.gitattributes`](.gitattributes) stores every text file with LF and checks it out with LF, Windows included. Shell scripts (`*.sh`, `.githooks/*`) are always LF; Windows-only scripts (`*.cmd`, `*.bat`) are checked out with CRLF. [`.editorconfig`](.editorconfig) makes editors write UTF-8 with the same line endings. Leave `core.autocrlf` at `false` or unset (`git config core.autocrlf false`): the `eol` rules in `.gitattributes` take precedence over it, so `true` adds nothing here and only makes the setup harder to reason about.
- **Binary files.** Every binary type the stack uses (images, fonts, audio, video, `*.glb`, `*.pdf`, archives) is marked `binary` in `.gitattributes`: never converted, never text-diffed, never merged line by line. `*.svg` stays text so it can be diffed. Adding a new binary type means adding a line to `.gitattributes`; keep file extensions lower case, because Linux matches attribute patterns case-sensitively.
- **Executable scripts.** Every `*.sh` and every `.githooks/` file is tracked as executable (mode `100755`). On Windows `core.fileMode` is `false`, so Git stores a new script as `100644`. Mark it before committing: `git add --chmod=+x path/to/script.sh` (for a file already tracked: `git update-index --chmod=+x path/to/script.sh`), then check with `git ls-files -s path/to/script.sh`.
- **Check:** `sh scripts/check-file-policy.sh` fails on CRLF or mixed line endings in the index, a binary file of a type `.gitattributes` does not list, a script that is not executable, or a reached Git LFS trigger. Its tests: `sh scripts/check-file-policy.test.sh`. CI runs both on every pull request (`.github/workflows/ci.yml`, [#37](https://github.com/AndriiZakopets/pet-game/issues/37)); locally `sh scripts/checks/all.sh` runs them with the other docs checks.
- **Git LFS: not now** (decided in [#31](https://github.com/AndriiZakopets/pet-game/issues/31) on 2026-12-06, confirmed with these thresholds by the owner 2026-12-07). Binary files are committed to Git directly. GitHub Free includes 10 GiB of LFS storage and 10 GiB of LFS bandwidth per month; with a $0 budget, LFS is blocked for the rest of the month once a quota runs out, and every CI checkout of LFS files counts against the bandwidth ([GitHub Docs: Git LFS billing](https://docs.github.com/en/billing/concepts/product-billing/git-lfs), accessed 2026-12-06). Without LFS, GitHub warns on files over 50 MiB, blocks files over 100 MiB and recommends keeping a repository under 1 GB ([GitHub Docs: About large files on GitHub](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github), accessed 2026-12-06). **Trigger that reopens the decision:** the first binary file over 5 MiB, or binary files in the current tree over 200 MiB in total (history keeps replaced versions, so also check `git count-objects -vH` against GitHub's 1 GB recommendation when binaries change often); `scripts/check-file-policy.sh` fails when either is reached. Adopting LFS rewrites history and uses a metered quota, so it gets its own ADR.

For the code: [Node](https://nodejs.org/) 26 (the version in [`.node-version`](.node-version); installs refuse other versions) and pnpm 12 (`npm install -g pnpm@12.26.0`, the version in `package.json` → `packageManager`). An older standalone pnpm (for example 10.x in `%LOCALAPPDATA%\pnpm\pnpm.exe`) that comes first on `PATH` cannot switch to pnpm 12 and makes every `pnpm` command fail: uninstall it or take it off `PATH` first, install pnpm 12 (`npm install -g pnpm@12.26.0`, or the install script with `PNPM_VERSION=12.26.0`), and check that `pnpm --version` prints `12.26.0`. Then:

```sh
pnpm run setup   # checks Node, installs from the lockfile and Chromium for e2e (`-- --all`: Firefox and WebKit too)
pnpm verify      # format, lint, typecheck, tests, dependency licenses: what CI's checks job runs
pnpm e2e         # builds the web shell, starts both room servers on one store in .local/e2e-rooms/ and runs the Playwright + axe tests in Chromium: what CI's e2e job runs
pnpm dev         # the web shell at http://localhost:5173 (redirects to /uk/ or /en/), the standard room server at http://localhost:8787 and the realtime room server at http://localhost:8788
pnpm bots        # bots create a probe-realtime room on `pnpm dev`'s stack, start it and play for 10 s; prints the room's invite link on stderr and a JSON summary on stdout (flags: --room, --duration (0: until Ctrl+C), --players, --transport=webrtc|websocket, --url, --web, --seed)
pnpm format      # fix formatting
pnpm worktrees:prune   # lists the agent worktrees of merged or closed PRs idle for 24 h that can go, and why each other one stays; --apply removes them (docs/standards/ai-agents.md → Task lifecycle 9)
```

A new workspace package joins the references in the root [`tsconfig.json`](tsconfig.json).

`pnpm dev` keeps room records in `.local/rooms/`, one JSON file per room (the file `RoomStore`, [ADR-0011](docs/adr/0011-environments-testing.md)), shared by both room servers like the cloud store, so a room survives a restart of a room server and the start hand-off works across the two processes; delete `.local/` to start empty. `ROOM_STORE=emulator` keeps them in the Firestore emulator instead (start it with `npx firebase-tools emulators:start --only firestore`, Java 21; `127.0.0.1:8080` unless `FIRESTORE_EMULATOR_HOST` says otherwise), the same adapter the cloud uses (`ROOM_STORE=firestore`, documents `lineages/<lineage>/rooms/<code>`); with `FIRESTORE_EMULATOR_HOST` set, `pnpm test` also runs the `RoomStore` contract tests against it. `MANIFEST_URL` (a file or a `gs://` URL) points a room server at a release manifest, read at start and every 30 s: when it names another build for the server's pool, the server drains and moves its lobby rooms to that build (`GET /health` shows `draining` and `rooms`). The realtime room server's WebRTC game channel uses UDP ports 40000–40099 (`UDP_PORT_BEGIN` / `UDP_PORT_END` override them; `--no-webrtc` leaves every client on the WebSocket). Its ICE candidates are on the address it listens on, 127.0.0.1 locally (`RTC_BIND_ADDRESS` overrides it). To try a room, open http://localhost:5173 in two browser windows that do not share storage (for example a normal and a private window): each window is a separate player. http://localhost:5173/uk/?game=probe-realtime creates a room of the probe squares (hidden from the catalog): the host starts it, both windows follow the room to the realtime room server, and the arrow keys (or A, D, W, Space) move and jump. To watch the bots or play with them: run `pnpm bots --duration=0` and open the invite link it prints (a person who joins a running room gets a free seat), or create a probe-squares room in the browser, run `pnpm bots --room=<code> --duration=0` and start the room once the bots are in; Ctrl+C stops the bots and prints the summary. Stop `pnpm dev` before `pnpm e2e`: the e2e run reuses room servers already on ports 8787 and 8788, and `pnpm dev`'s keep the normal per-IP limits and another store. The ports are fixed: the room server accepts requests only from the web shell on 5173 (dev) and 4173 (preview), so if one of them is taken Vite stops with an error instead of moving to the next port; free the port and start again. The room server listens on 127.0.0.1 only (`HOST` overrides it, for example `HOST=0.0.0.0` in a container). The deployed room servers run from container images: `pnpm build` bundles each server into `apps/room-server-*/dist/server/main.js` with esbuild (`build.ts`), and `docker build -f apps/room-server-standard/Dockerfile .` (or `room-server-realtime`, from the repository root) builds the image the way CI does (`ci.yml` → `images`; `release.yml` pushes them). `pnpm --filter @pet-game/bots smoke -- --url=http://localhost:8787` runs the deploy smoke that releases run against a dark build (`--build=<id>` checks the build, `--repeat-for=<seconds>` makes it the canary).

AI agents get their MCP servers from [`.mcp.json`](.mcp.json) (chosen in [ADR-0012](docs/adr/0012-mcp-automation.md)); none needs a token and nothing secret is committed. For GitHub, agents use `gh` on the owner's login (`gh auth login`); there is no GitHub MCP server ([ADR-0022](docs/adr/0022-agents-use-owner-gh-login.md)). Branch writes go through `git`, never through the GitHub API, so the hooks run. The one exception is `gh issue develop`, which creates a topic branch at `main`'s head and links it to its issue ([#168](https://github.com/AndriiZakopets/pet-game/issues/168)): it adds no commit for a hook to check ([ADR-0026](docs/adr/0026-topic-branches-linked-to-issues.md)).

## Licensing

Decided in [ADR-0023](docs/adr/0023-license-policy.md) (not legal advice):

- **This project's own code, docs, art, audio, levels and names: all rights reserved.** There is no `LICENSE` file; a license is chosen only if the repository goes public.
- **Contributions:** no formal terms (no DCO, no CLA).
- **Dependencies:** permissive licenses only: `MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Apache-2.0`, `0BSD`, `MPL-2.0` (unmodified, no patches), plus the permissive equivalents `MIT-0`, `BlueOak-1.0.0`, `Python-2.0`, `Unlicense`, `CC0-1.0` and `CC-BY-4.0` (named data packages only); fonts `OFL-1.1`, listed in `CREDITS.md`, with `OFL.txt` kept next to the font files. GPL, LGPL, AGPL and unknown licenses are forbidden. Own workspace packages are `"private": true`, `"license": "UNLICENSED"`. CI enforces the list: `pnpm licenses:check` ([`scripts/licenses/`](scripts/licenses/)). The web build writes the license notices of the packages it ships to `third-party-licenses.txt`, linked from the site's footer.
- **Third-party assets:** only `CC0-1.0` or `CC-BY-4.0`, each file listed in a `CREDITS.md` next to the assets (file, source URL, author, license); CC BY credits are also shown to players.
