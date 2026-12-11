# Vision

## What we are building

A website where friends pick a casual multiplayer game, create a session and play together within seconds. One shared platform (catalog, identity, sessions, lobby, i18n, accessibility) and a growing set of games that plug into it.

The first game is an original cooperative puzzle platformer: players must cooperate physically — stand on each other, push objects together, share a key — to clear short levels.

## Players and sessions

- Anyone can play without an account: choose a nickname, create or join a session.
- Join by short room code or by invite link.
- Scale target: ~8 players per room. A guideline for sizing, not a hard system limit — the platform supports any per-game maximum.
- Expected load at launch: a handful of concurrent rooms (friends and acquaintances).
- Accounts and sign-in are optional extras for later; the platform core supports an identity abstraction from day one (anonymous now, accounts later).

## Game categories

The catalog mixes two kinds of games; the platform serves both without forcing one kind's needs on the other (task-13, ADR-0017):

- **Realtime** — continuous movement and physics, many updates per second. Example: the first game, the co-op platformer.
- **Event-driven** — state changes only on player actions or timers, a few updates per minute. Example: Codenames-style party and board games.

## Platform

- Browser only, desktop first. Keyboard and gamepad input.
- Mobile/touch: a later, per-game adaptation. The foundation only requires that games read **input actions** (jump, left, interact), never raw keys, so new input methods plug in later.
- Locales: Ukrainian (primary) and English from the first release, switchable at runtime.

## Constraints

| Constraint | Value |
|---|---|
| Monthly budget | The AI subscription (Claude Pro, monthly, $20 list price; ADR-0010) is budgeted separately. **Everything else ≤ $10/month** — Google Cloud, GitHub and any other paid service; the owner's personal domain is not a project cost. $10 is the working target; it may rise to at most **$15** only with an explicit owner decision in a PR (owner, 2026-12-06). |
| Hosting | Google Cloud only, for everything (ADR-0016) |
| Region | Closest to Ukraine (Google Cloud: `europe-central2`, Warsaw), unless research shows a cheaper location with acceptable latency |
| Team | Solo developer (≈99%), occasional collaborator access |
| Repository | One monorepo (ADR-0015) on GitHub, public since 2026-12-11 (owner; [#216](https://github.com/AndriiZakopets/pet-game/issues/216)): free Actions minutes and branch protection on GitHub Free |
| Paid services | Free tiers and free alternatives first; a paid plan only when no free option works, with its cost justified |
| Releases | Must never break sessions in progress |

The budget implies: scale-to-zero services, free tiers, no always-on clusters or managed caches unless they fit the target.

## Proportionate security and process

Owner, 2026-12-07: this is a hobby project for friends, not a corporate product. It will never seek a certification such as SOC 2.

- **Controls exist only where they prevent real damage:** leaked secrets, surprise bills, misuse of players' personal data, broken live games, and cheating past server authority. Every non-negotiable in `AGENTS.md` stays as it is; this section only trims ceremony around them.
- **Not wanted:** certifications and compliance policies, a security contact or `SECURITY.md` disclosure policy, vulnerability response times (SLAs), bug bounties, paid security tiers (for example GitHub Secret Protection), audit-trail ceremonies, and alert or notification emails nobody acts on (the budget alerts that drive the cost guards stay).
- **Free automated checks over procedures.** A check that fails a hook or a CI job is preferred to a rule that needs the owner's attention. Today: secret scanning in git hooks and CI, a dependency audit in CI, automatic dependency updates, free GitHub settings and budgets with cost guards; the exact checks are in `docs/standards/security-privacy.md` → Verification.
- **Process keeps the owner out of the loop**, not adds steps for the owner. A process step earns its place by catching real defects or saving the owner's time.
- **Before proposing a control or a process step, agents ask: "would a solo hobby developer do this?"** If not, and it protects none of the things above, they drop it rather than ask.

## Non-goals (for now)

- Native mobile apps, touch controls.
- Monetization, ads.
- Public matchmaking with strangers.
- Ranked play, anti-cheat beyond server authority.
- User-generated content.

## Quality bar

Stability first: tests at every level, reproducible environments, automated deploys with rollback, live sessions surviving releases.

## References

Products the owner named as references (2026-12-06). We take mechanics and flow from them, never their names, wording, art, audio, levels, word lists or branding (AGENTS.md → Original content only).

- **First game — PICO PARK (TECOPARK):** the reference for co-op puzzle platformer mechanics. That includes a **shared camera**: every player sees the same view, the same as the server; the camera's state is part of the authoritative simulation, not only the players' positions; players cannot leave the camera's bounds. Our game keeps its own name, art, audio and levels. Details in [#60](https://github.com/AndriiZakopets/pet-game/issues/60)'s design document. Research: [#122](https://github.com/AndriiZakopets/pet-game/issues/122), report [015](research/015-pico-park-mechanics.md).
  - **We take:** the escort loop (a key carried to the door, and the level ends only when everyone is at the exit); one mechanic per level group, then combinations; stacking; crates that need several pushers; plates and gates; moving platforms; fast retries; teaching by play, without text.
  - **We do differently:** online flow is the platform's (room code, host transfer, seat hold, N and N-1 builds), so a leaving player or host never ends the room; players are told apart by more than colour; Ukrainian and English from the start.
  - **Proposed (owner to confirm in [#108](https://github.com/AndriiZakopets/pet-game/issues/108)):** no tether, ball, pull or per-player-role mechanics at launch (continuous physics is costly to make deterministic, report 015 → Implications for us); no battle or endless modes inside this game. Whether a fall restarts the whole team or only respawns that player is open for the owner ([#108](https://github.com/AndriiZakopets/pet-game/issues/108)).
- **Platform UX and the word game — [pidval-bgames.com.ua](https://pidval-bgames.com.ua/):** the site's flow (catalog, rooms, joining) is the reference for our platform UX, and its Alias-style game is the reference for the word game's flow ([#83](https://github.com/AndriiZakopets/pet-game/issues/83)). Our site and game use their own name, wording, word lists and look; copy no content or branding. Research: platform flow [#123](https://github.com/AndriiZakopets/pet-game/issues/123), games and mechanics [#124](https://github.com/AndriiZakopets/pet-game/issues/124).
  - **We take** from its platform flow ([research 016](research/016-pidval-platform-ux.md)): the home page is the catalog, with one case-insensitive code box for every game; the room's link is the invite; a one-field nickname gate on join, guest by default; game settings visible to everyone in the lobby and edited by the host; a reload or a short absence costs nothing; host tools per member (kick, make host).
  - **We do differently:** Ukrainian **and** English with a runtime switch (it is Ukrainian only); WCAG 2.2 AA (it lacks landmarks, live regions and text for its icon markers); longer room codes without look-alikes (it uses 4 characters); a visible away state and a host hand-over after 30 s; no paid cosmetics or tiers (Non-goals: monetization). Questions for [#107](https://github.com/AndriiZakopets/pet-game/issues/107), not yet decided: whether a room is created in one click with defaults (settings edited in the lobby) or after a settings form; whether there is a separate game page; seat-first or spectate-first joining; per-game ready-checks and teams in the lobby; per-game rules pages and a first-time guide; how much besides "pick a game" the home page carries.
  - **Its games** ([research 017](research/017-pidval-games-mechanics.md)): all 17 of its games are event-driven; 15 fit `sync-event` on the standard pool as designed; its drawing game (stroke streaming) and shape-collage game (action rate) do not fit the kit as designed, to be revisited only if we ever build them (owner, 2026-12-08). Candidate later games are listed as ideas in ROADMAP → Phase E.
  - **We take** for the word game: the core loop (teams alternate, a rotating explainer, a turn timer, guessed and skipped marks, an end-of-turn review, equal turns per team) and host-set teams, turn length and a target score.
  - **We do differently** in the word game and catalog: our own curated word packs instead of unreviewed player-made ones (user-generated content stays a non-goal); adjustable and untimed turns for accessibility; no public room lists (no public matchmaking).
  - **Proposed for the word game (owner to confirm in [#109](https://github.com/AndriiZakopets/pet-game/issues/109)):** a deck fixed at game start, a review that always times out, and our final-word, skip and game-end defaults ([#83](https://github.com/AndriiZakopets/pet-game/issues/83), [#85](https://github.com/AndriiZakopets/pet-game/issues/85)).
  - **Open for [#106](https://github.com/AndriiZakopets/pet-game/issues/106):** several of its games lean on voice; voice is a later idea in ROADMAP → Phase E and in-room text chat is not planned.
