# Security and privacy

Scope: a friends-only hobby site (`docs/VISION.md` → Proportionate security and process). These rules protect what can cause real damage here: leaked secrets, surprise bills, players' personal data, broken live games and cheating past server authority. The OWASP Top 10 is a reading list for reviewers, not a compliance baseline.

Not required, and not to be proposed (owner, 2026-12-07): certifications or compliance checklists, a security contact or disclosure policy (`SECURITY.md`), vulnerability response times, bug bounties, paid security tiers such as GitHub Secret Protection, and alert or notification emails nobody acts on (the budget alerts that drive the cost guards, ADR-0013, stay). A rule here is either enforced by a free automated check or marked review-only in Verification.

## Server authority

1. Clients send **inputs** (pressed actions with sequence numbers), never state. The server simulates and broadcasts state.
2. Every inbound message is schema-validated, size-limited and rate-limited at the boundary. Invalid input is dropped and logged, never crashes a room.
3. Room membership and host privileges are checked on the server for every action.

## Anonymous access and abuse

1. Room codes are random, short-lived and not guessable by enumeration (enough entropy plus join rate limits per IP/session).
2. Rate limits on room creation, joins and messages, in the room-server shell (no Cloud Armor; ADR-0013, limits in research 010 → section 3). Failed code lookups are capped at 600 an hour per lineage; past the cap, code lookups are refused until the hour ends.
3. Nicknames: length limit, Unicode normalization, profanity filter, rendered as text (never as HTML).
4. Rooms close when empty or idle, or when a cost guard's 30-minute wind-down ends them (ADR-0013); resource caps per room and per instance protect the budget.
5. Tokens are random, sent over TLS only, never put in URLs or logs, and expire. The anonymous browser identity token (ADR-0017) lives in `localStorage`, is replaced after 30 days without use, carries no nickname (that is a separate field, so renaming keeps the identity), and rooms store only its hash.

## Secrets and supply chain

1. No secrets in the repository, logs, client bundles or error messages. Secrets come from Secret Manager or CI secrets by name.
2. CI authenticates to the cloud without long-lived keys (workload identity federation).
3. Least-privilege service accounts per environment; agents get no production write access.
4. Dependencies are pinned via lockfile, scanned by `pnpm audit` in CI, which fails the build (no Dependabot alert emails), and updated monthly by Dependabot (ADR-0020).
5. Dependency licenses come from the permissive allow list in ADR-0023 (README → Licensing); CI checks it (`pnpm licenses:check`), and the client build ships a third-party licenses file (`third-party-licenses.txt`, linked from the site's footer). Third-party assets are `CC0-1.0` or `CC-BY-4.0` and listed in the `CREDITS.md` of their folder, CC BY credits are shown to players, and fonts are `OFL-1.1`, listed in `CREDITS.md`, with `OFL.txt` next to them.

## Personal data (GDPR applies: EU players)

1. Collect the minimum: a nickname and an anonymous browser identity (`playerId` plus a secret `identityToken`, ADR-0017). No email, no real names unless accounts are added later.
2. No third-party tracking or analytics cookies without consent. ADR-0013: no analytics script and no cookies at all; product numbers come from server-side counters, so no consent banner is needed (the `localStorage` identity is strictly necessary).
3. Room records (ADR-0017) keep nicknames only while the room lives and are deleted 24 hours after it closes.
4. Logs carry `playerId`, never the `identityToken`, never IP addresses, with 30-day retention. Rate limits key on a daily-salted IP hash held only in memory, never logged or stored; Cloud Run request logs are excluded except errors (ADR-0013).
5. A short privacy page in both locales, with the required parts listed in research 010 → section 5 (ADR-0013).

## Verification

- Fuzz/property tests feed malformed and hostile messages to the server.
- Dependency and secret scanning run in CI; secret scanning also runs in the `pre-commit` and `pre-push` git hooks. GitHub's paid Secret Protection is not used: owner's decision, 2026-12-07, in [#32](https://github.com/AndriiZakopets/pet-game/issues/32) (a pet project needs no certification-grade scanning).

| Rule | Check | Runs in | Status |
|---|---|---|---|
| Server authority 1: inputs, never state | contract tests on `room-protocol` (no client message carries state) | CI `checks` | [#28](https://github.com/AndriiZakopets/pet-game/issues/28) |
| Server authority 2: validate, limit, drop | fast-check fuzz tests feed malformed, oversized and hostile messages to the codecs and room servers: no crash, message dropped and logged | CI `checks` | Now for the control channel: Zod schemas at the room-server shell (`packages/room-server/src/protocol-schema.ts`), fuzzed in `protocol-schema.test.ts`; dropped and logged without the payload, room kept (`packages/room-server/test/server.test.ts`, [#138](https://github.com/AndriiZakopets/pet-game/issues/138)). Now for the realtime game channel ([#139](https://github.com/AndriiZakopets/pet-game/issues/139)): the strict binary codec, fuzzed in `packages/sync-realtime/src/core/wire.test.ts`; oversized (over 128 bytes), undecodable and server-only messages dropped and reported (`packages/sync-realtime/src/server/index.test.ts`) and logged once per IP hash without the payload (`packages/room-server/test/handoff.test.ts` → "logs a game message the game drops"); DataChannel messages over 1 KiB never copied (`packages/transport-webrtc/src/index.test.ts`) |
| Server authority 3: membership and host checks | `room-core` unit and property tests | CI `checks` | Now for the lobby: `packages/room-core/src/room.test.ts`, `room.property.test.ts` ([#138](https://github.com/AndriiZakopets/pet-game/issues/138)); in-game rules with the sync kits ([#28](https://github.com/AndriiZakopets/pet-game/issues/28)) |
| Abuse 1: room codes | property tests of the generator's alphabet, length and uniform draw (`packages/room-core/src/room-code.test.ts`); integration test of join rate limits | CI `checks` | Now: the generator; join limits per IP hash and the failed-lookup cap (`packages/room-server/test/server.test.ts` → "rate limits", [#138](https://github.com/AndriiZakopets/pet-game/issues/138)). The cap is per process until the lineage-wide counter lands with Firestore ([#140](https://github.com/AndriiZakopets/pet-game/issues/140)) |
| Abuse 2, 4: rate limits, resource caps | integration tests | CI `checks` | Now: create, join and message limits, connections per IP, frame and message size, empty rooms closing (`packages/room-server/test/server.test.ts`, `packages/room-core/src/room.test.ts`; limits in `packages/room-server/src/limits.ts`, [#138](https://github.com/AndriiZakopets/pet-game/issues/138)); game messages per connection (400/s, bursts of 800) and their 128-byte cap ([#139](https://github.com/AndriiZakopets/pet-game/issues/139): `packages/room-server/test/handoff.test.ts` → "game channel limits", `packages/sync-realtime/src/server/index.test.ts`); the 3-open-rooms cap per `playerId`, idle timeouts and per-instance caps: [#48](https://github.com/AndriiZakopets/pet-game/issues/48), [#28](https://github.com/AndriiZakopets/pet-game/issues/28) |
| Abuse 3: nicknames rendered as text | oxlint `react/no-danger` (no `dangerouslySetInnerHTML`) anywhere in `apps/web` and game clients; unit tests of normalization and limits | CI `checks` | Now: normalization and the 24-character limit (`packages/room-core/src/nickname.test.ts`, [#138](https://github.com/AndriiZakopets/pet-game/issues/138)); the lint rule: [#98](https://github.com/AndriiZakopets/pet-game/issues/98); the profanity filter: [#40](https://github.com/AndriiZakopets/pet-game/issues/40) |
| Abuse 5, Personal data 4: tokens never in URLs or logs | a log test asserts no line contains a test `identityToken`; review | CI `checks` | Now: `packages/room-server/test/server.test.ts` → "logs" (no token, no IP address; [#138](https://github.com/AndriiZakopets/pet-game/issues/138)); otherwise review-only |
| Secrets 1: no secrets in the repository | gitleaks (`.gitleaks.toml`) in `.githooks/pre-commit` (staged changes) and `pre-push` (pushed commits); tests: `sh .githooks/hooks.test.sh` | git | Now ([#32](https://github.com/AndriiZakopets/pet-game/issues/32)) |
| Secrets 1: no secrets in the repository | gitleaks 8.30.1 in CI (`.github/workflows/ci.yml` → `checks`): pull request commits; full history on push to `main` and weekly (spec in [#32](https://github.com/AndriiZakopets/pet-game/issues/32) Notes) | CI | Now ([#37](https://github.com/AndriiZakopets/pet-game/issues/37)) |
| Secrets 1: no literal tokens in `.mcp.json` | check that every credential value is an `${ENV}` reference | CI | [#100](https://github.com/AndriiZakopets/pet-game/issues/100) |
| Secrets 2–3: keyless CI, least privilege, no agent production writes | — (IaC review) | — | review-only |
| Secrets 4: lockfile, scanning, updates | `pnpm install --frozen-lockfile` in CI; Dependabot version updates, monthly (`.github/dependabot.yml`); `pnpm audit --audit-level=high` in `checks` and weekly `audit.yml` (ADR-0020) | CI | Now: frozen install (`pnpm run setup`), Dependabot for npm and GitHub Actions, `pnpm audit` in `ci.yml` → `checks` when `pnpm-lock.yaml` changed and in `.github/workflows/audit.yml` weekly ([#37](https://github.com/AndriiZakopets/pet-game/issues/37), [#28](https://github.com/AndriiZakopets/pet-game/issues/28)); Docker and OpenTofu Dependabot blocks land with the first Dockerfile and `infra/` ([#28](https://github.com/AndriiZakopets/pet-game/issues/28)) |
| Secrets 5: dependency licenses | `pnpm licenses:check` ([`scripts/licenses/`](../../scripts/licenses/)): `pnpm licenses list --json` against the ADR-0023 allow list, development dependencies included; `CC-BY-4.0` only for packages in `CC_BY_DATA_PACKAGES`; non-SPDX strings through `LICENSE_OVERRIDES`; fails on an MPL-2.0 package in `patchedDependencies`. The client build emits the third-party licenses file (`apps/web` → `pnpm build` runs `scripts/licenses/emit-notices.ts`: `pnpm licenses list --json --prod` plus each package's license text) | CI `checks`; the file: CI `e2e` | Now: the check, and the file (e2e asserts it is served; [#137](https://github.com/AndriiZakopets/pet-game/issues/137)) |
| Secrets 5: assets and fonts (`CREDITS.md`, CC0 or CC BY, player-visible CC BY credits, `OFL.txt`) | — | — | review-only until [#62](https://github.com/AndriiZakopets/pet-game/issues/62) specifies a check that every asset file is listed in its `CREDITS.md` |
| Personal data 1–3, 5 | room record TTL integration test; the rest | CI | Now for the file `RoomStore` (`packages/room-server/test/server.test.ts` → "file RoomStore", [#138](https://github.com/AndriiZakopets/pet-game/issues/138)); the Firestore TTL policy: [#140](https://github.com/AndriiZakopets/pet-game/issues/140); otherwise review-only |
