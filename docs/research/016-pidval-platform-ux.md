# 016: The reference site's platform flow

- Issue: #123
- Date: 2026-12-08
- Outcome: context for the platform refinement ([#107](https://github.com/AndriiZakopets/pet-game/issues/107)) and the global refinement ([#106](https://github.com/AndriiZakopets/pet-game/issues/106)). No decision is taken here, so there is no ADR; the design questions are listed in [Open questions](#open-questions-for-the-refinement).

## Question

How does the reference platform site named in `docs/VISION.md` → References work end to end, from the first visit to the end of a game? Which parts of its flow should our platform adopt, change or avoid, within our standards (i18n, accessibility, server authority, live sessions survive releases)?

This report covers the platform flow only: catalog, rooms, joining, lobby, identity, settings. The site's games and their rules are researched in [#124](https://github.com/AndriiZakopets/pet-game/issues/124).

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| Original content only | AGENTS.md, VISION → References | We take flow and mechanics. No names, wording, art, word lists or branding are copied; every flow below is described in our own words, no UI strings are quoted and no screenshots are kept. |
| Room model already decided | [ADR-0017](../adr/0017-platform-room-runtime.md) | Room codes (6 characters, 31-character alphabet), browser identity (`playerId` + `identityToken`, 30 days), seat hold 60 s, host passes on after 30 s away, Lobby → Starting → InGame ⇄ Intermission → Ended → Closed. Findings that contradict these are refinement questions, not silent changes. |
| Ukrainian and English, switchable at runtime | [ADR-0004](../adr/0004-product-baseline.md), [i18n](../standards/i18n.md) | Any flow we take must work in both locales and survive a language switch mid-room. |
| WCAG 2.2 AA for platform UI | [accessibility](../standards/accessibility.md) | The reference's accessibility gaps are things to avoid, not copy. |
| Server is authoritative | [security-privacy](../standards/security-privacy.md) | Host powers and start rules are checked on the server. |
| Desktop first; mobile is a later per-game adaptation | VISION → Platform | Mobile observations inform layout, not scope. |
| Proportionate | VISION → Proportionate security and process | One guest walkthrough with two browser profiles; no accounts, no load, no spam rooms. |

## Method

On 2026-12-08 an agent opened the site in Playwright as a guest, in two isolated browser profiles (one creating a room, one joining it), at desktop width and at 375 CSS px. It created **one** room in the word-explaining game, joined it from the second profile by code, played the start of one round, reloaded the joiner's page, left as the host and came back, tried one unknown code, and opened the catalog, a game's details popover and the rules index. It inspected the accessibility tree, `localStorage` and the loaded resources. It did not sign in, did not use chat or webcams, and did not visit the paid features.

Everything marked **[observed]** comes from that walkthrough of [the site](https://pidval-bgames.com.ua/) (accessed 2026-12-08). One session with two players is a small sample: behaviour that may depend on the game, on timing or on more players is marked *unverified*. Facts from public pages are cited in [Sources](#sources).

## 1. Site map and flow

```text
Home page = catalog ─click a game─► room created at once ──► room page (lobby view)
   │   └─ details  ──► "create room" ─┘                         │  share code or URL
   │                                                              ▼
   └─ code box ──► (nickname gate if none) ──► same room page ◄── friend opens /<game>/<CODE>
                                                                  │  join a team, first player starts
                                                                  ▼
                                                in game ──► round review ──► next turn … ──► restart
```

| Step | What the player sees and does | Notes |
|---|---|---|
| **Home page** | One page is both home and catalog: a hero with the site name, counters of players online and active rooms, sign-in buttons, a room code box, a carousel of featured games with a short pitch and "play" / "rules" buttons, then a grid of all games (about 17), links to rules and a privacy policy, and a floating chat button. A support (donation) button, an app-store link, Discord links, an update log and a seasonal theme toggle sit around it. [observed] | No language switcher anywhere. [observed] |
| **Game page** | There is no separate game page. A small details popover per game (opened from a badge on its game card) shows a one-line pitch and a "create room" button. Full rules live on separate pages, `/rules/<game>` (rules pages), indexed for search. [observed] | The rules pages double as search-engine entry pages (*unverified* intent). |
| **Create room** | Clicking a game card **creates a room immediately**, with default settings, and navigates to `/<game>/<CODE>`. There is no form before the room exists. [observed] | Settings are changed later inside the room. |
| **First-time guide** | On first entry into a game's room a modal step-by-step guide (five tabs: how to play, rules, options, how to win, a try-it demo) opens over the lobby; it is remembered per browser after it is closed. [observed] | |
| **Invite** | The room page **hides the code by default** (shown as dots, with an eye toggle), and a button copies the code. The URL `/<game>/<CODE>` itself works as an invite link. No QR code and no "copy link" button were seen. [observed] | The hidden code looks like a streamer mode (the settings also offer to connect a streaming account); *unverified* that this is the reason. |
| **Join** | A friend types the code in the home-page code box (lowercase accepted) or opens the URL. Without a nickname a gate asks for one (or sign-in) before entry; the room code is shown on that gate. [observed] | The code alone finds the room; the game is not needed. [observed] |
| **Unknown code** | An inline "room not found" message next to the code box; the player stays on the home page. [observed] | The message is not in a live region. [observed] |
| **Lobby** | The room page itself is the lobby: everyone enters as a **spectator** in a watcher strip; game-specific columns (two teams in this game) each have a "join" button. Members on a team are listed; the host is marked with a crown icon. A settings side panel opens over the room. [observed] | No ready-check. [observed] |
| **Start** | In this game the player whose turn it is gets the start button, not the host; it appeared once each team had a player. [observed] | Who may start is probably per game (*unverified*). |
| **In game** | The same page switches to the round view (timer, word, team scores). The host keeps a pause control and kick buttons during play. [observed] | |
| **Results** | After a round a review step lets the team check the words before points are counted; the lobby columns stay visible. [observed] | End of the whole game not reached. |
| **Rematch / back to lobby** | A host-only "start over" button in the settings panel resets the game in the same room. [observed] | No separate results or rematch screen was reached; *unverified* what the end of a full game looks like. |
| **Leave** | A home button in the room header goes straight to the home page, with no confirmation. [observed] | |

## 2. Identity

- **Guest by default.** Anyone plays with only a nickname. Sign-in through two third-party providers is offered on the home page, in the nickname popover and on the join gate, but is never required. [observed]
- **Nickname.** Set from a header button that opens a small popover (current name, a text field, save/cancel); also asked by the join gate when missing. It is stored in `localStorage` and reused on the next visit. [observed] Nickname length and content rules were not probed (*unverified*).
- **Browser identity.** On entering a room the site stores a random client ID in `localStorage`. After a reload the joiner came back to the same team, and the host who left and returned got the host role and seat back. [observed] How long the ID lasts is *unverified*.
- **Avatars and colours.** Guests get no avatar; a tip on the home page says signing in unlocks a profile photo, a frame and a nickname animation. Custom team names and colours are behind a paid supporter level. [observed]
- **Other storage.** Feature flags, a cached catalog and "seen" flags for tips and guides in `localStorage`; Google Analytics cookies are set on the first visit. [observed]

## 3. Rooms

| Topic | Observed | Our design today |
|---|---|---|
| **Code format** | 4 characters, upper-case letters and digits (one sample: letters and a digit); typed lower-case works. [observed] Alphabet and look-alike handling *unverified*. | 6 characters from a 31-character alphabet without look-alikes (ADR-0017). |
| **Code scope** | One code space for all games; the URL carries the game and the code. [observed] | One code space; invite link `/<locale>/join/<code>` (ADR-0017). |
| **Host** | The creator is host. Host powers seen: change settings, kick, make another member host, pause during play, lock the lobby, shuffle teams, restart the game. Non-hosts see the same settings panel read-only. [observed] | Host: settings, kick, start, transfer host (ADR-0017, #47). |
| **Settings** | Per game, edited live in the room after creation, not before: number of teams, round time, target score, a rule toggle, word pack. [observed] | Form before create (#44) and host edits in the lobby (#47). |
| **Player limits** | Not shown in the room or catalog. *unverified*. | `players.min` / `players.max` per game, shown on the catalog (#41). |
| **Spectators** | Every member starts as a spectator and opts into a team; a player can go back to watching. [observed] | Joiners take a seat; spectators only when full or after the seat hold (#45, #53). |
| **Refresh** | Reloading keeps the member's place. [observed] | Resume with the browser identity (#52). |
| **Host leaving** | The host left mid-round to the home page: the round went on, the host was still listed with the crown 60 s later, and got everything back on return. No hand-over was seen in that time. [observed] Whether host passes on later is *unverified*. | Host passes on after 30 s away (ADR-0017, #47). |
| **Disconnect marker** | No visible "away" mark on the absent host. [observed] | "Away (seat held 0:42)" (#46, #53). |
| **Idle rooms** | Not tested. *unverified*. | Closing timers (#48). |
| **Lobby lock** | The host can close the lobby to newcomers. [observed] | Not planned. |

## 4. Languages and accessibility

- **Languages.** Ukrainian only: `<html lang="uk">`, `hreflang` alternates list only Ukrainian, and no switcher or English text was found. [observed] Our product ships Ukrainian and English with a runtime switch (ADR-0004), so there is nothing to take here except that Ukrainian-first copy works well for this audience.
- **Keyboard.** Controls are native buttons and links, so they are reachable and have names (often from `title`). [observed] Animated buttons (a pulsing start button) and side panels that cover other controls made scripted clicks fail until the panel was closed; a keyboard user would meet the same overlap (*unverified* without a manual walkthrough).
- **Semantics.** One `main` landmark; no header, nav or footer landmarks and no skip link. The featured-game carousel repeats the full list of games five times in the accessibility tree. Popovers (nickname, game info, settings) are plain elements, not dialogs; the first-time guide is a proper dialog with tabs. Host and team markers are emoji without text alternatives. [observed]
- **Announcements.** The "room not found" message and lobby changes are not in live regions. [observed]
- **Contrast and motion.** A seasonal theme with animations is on by default (it can be switched off); `prefers-reduced-motion` handling was not checked (*unverified*). Contrast was not measured (*unverified*).

## 5. Mobile vs desktop, performance

- At 375 CSS px the home page has no horizontal scroll; header links collapse into a menu button. [observed] The room page at that width, and 320 CSS px with 200% zoom (accessibility rule 8), were not checked (*unverified*).
- The home page says friends join from a phone or a computer, and the site has a separate Android app on Google Play; whether the app shares rooms with the website is *unverified* ([Sources](#sources)).
- Pages and rooms felt instant on a fast connection; the room uses a WebSocket library bundle (`vendor-socket`), the rest are small lazy chunks. [observed] No measurements were taken; this is an impression, not a benchmark.

## 6. What works well and what does not

**Works well (player's view):**

1. **Two clicks to a room.** Click a game, share the URL. No form stands between the player and a room.
2. **One code box on the home page** that works for every game, case-insensitive.
3. **The URL is the invite.** Opening it lands in the room after a one-field nickname gate.
4. **Settings live in the room**, visible to everyone and editable by the host, so friends see what they are about to play.
5. **First-time guide per game** with a playable demo, shown once.
6. **Reload-safe.** A refresh, or the host stepping out and back, costs nothing.
7. **Spectate by default** lets late friends watch and pick a team themselves.

**Does not work well:**

1. **Busy home page:** donation, app, Discord, seasonal theme, sign-in, chat and two lists of games compete with "pick a game".
2. **Hidden code** makes sharing a code by voice one more click; there is no copy-link button.
3. **No visible away state** and no host hand-over seen: with the host gone, others cannot change settings or restart.
4. **Accessibility gaps:** no landmarks or skip link, emoji-only markers, no live regions, duplicated carousel content.
5. **Ukrainian only**, no runtime language choice.
6. **No confirmation on leaving** a running game.

## 7. Implications for us

Per downstream issue: what to **adopt**, **change** or **avoid**, and why. None of these changes an accepted ADR; points that would are listed as open questions.

| Issue | Adopt | Change or avoid | Why |
|---|---|---|---|
| [#38](https://github.com/AndriiZakopets/pet-game/issues/38) UI kit and layout | A compact header with nickname and settings slots; a mobile menu button at narrow widths (seen at 375 CSS px; 320 CSS px not checked, *unverified*). | Avoid the cluttered home page; avoid emoji-only markers, popovers that are not dialogs, and duplicated carousel content. Keep header/main/footer landmarks and a skip link. | WCAG rules 2, 4, 5; a calm page puts "pick a game" first. |
| [#39](https://github.com/AndriiZakopets/pet-game/issues/39) locales | Ukrainian-first copy. | The reference has no English and no switcher; ours must, in the header and inside a room, without dropping the socket. | ADR-0004, i18n standard. |
| [#40](https://github.com/AndriiZakopets/pet-game/issues/40) identity and nickname | Guest by default; nickname asked once, by a one-field gate on join, editable from the header; identity in `localStorage` survives reloads. | Sign-in stays out of scope (Phase E). No cosmetics tied to accounts or payment. | Matches ADR-0017; no monetisation (VISION non-goals). |
| [#41](https://github.com/AndriiZakopets/pet-game/issues/41) catalog and game pages | One page that is both home and catalog, with the code box on it; a game card with a short pitch and a details popover. | Keep a game page per game (our plan) but make "create room" reachable in one click from the catalog card too; show player range, which the reference hides. Rules pages per game are worth considering (open question). | Fast path to a room is the reference's strongest point. |
| [#42](https://github.com/AndriiZakopets/pet-game/issues/42) settings panel | Sound control and a theme/animation toggle reachable from inside a room. | Use a real dialog with focus trap; honour `prefers-reduced-motion`; no seasonal animation on by default. | Accessibility rules 1 and 7. |
| [#44](https://github.com/AndriiZakopets/pet-game/issues/44) create a room | Create first, adjust later: the room can exist with defaults, and the host edits settings in the lobby. | Our plan puts a settings form before create; consider making it optional (open question). Show the code plainly with "copy link" and "copy code". | Fewer steps to share; the hidden code adds friction. |
| [#45](https://github.com/AndriiZakopets/pet-game/issues/45) join by code or link | One global code box on the home page, case-insensitive; the link opens a nickname gate, then the room; the gate shows which room you are joining. | Put "room not found" in a live region with a next step; keep our longer, look-alike-free codes (4 characters are easy to guess). | ADR-0017 codes; accessibility rule 6; security standard (codes not guessable). |
| [#46](https://github.com/AndriiZakopets/pet-game/issues/46) lobby | The lobby is the room page; members listed by group with a host marker; settings visible read-only to non-hosts. | Mark host, away and spectator with icon **and text**; announce joins and leaves; ask before leaving a running game. | Accessibility rules 5 and 6; the reference shows no away state. |
| [#47](https://github.com/AndriiZakopets/pet-game/issues/47) ready-check and host controls | Host menu per member (kick, make host); host-only restart. Lobby lock and team shuffle are useful host tools for team games. | The reference has no ready-check and lets the turn player start; our ready-check may be optional per game (open question). Keep host hand-over after 30 s; the reference showed none in 60 s. | Server-checked host powers (security standard); a gone host must not block the room. |
| [#51](https://github.com/AndriiZakopets/pet-game/issues/51) capacity | Live counters of players online and active rooms on the home page are a cheap signal of life. | Show "busy" before create, not after; the reference showed no capacity state. Counters are optional and must not leak per-room data. | Capacity is shown, never hit as an error (owner, 2026-12-06). |
| [#52](https://github.com/AndriiZakopets/pet-game/issues/52) reconnect | Reload returns the player to the same place silently. | Show "reconnecting…" and an away mark to others; the reference shows nothing. | ADR-0017 reconnect; live-compatibility rule 5. |
| [#53](https://github.com/AndriiZakopets/pet-game/issues/53) absent players | Spectating is a normal, visible state, with an easy way back to playing. | Spectator-by-default on join is a different model from ours (seat first); keep ours unless the refinement changes it (open question). | ADR-0017 seats and spectators. |
| [#58](https://github.com/AndriiZakopets/pet-game/issues/58) results and rematch | A round review step owned by the game, inside a platform frame; host-only restart in the same room. | Give results and "back to lobby" their own clear screen; the reference hides restart in the settings panel. | Game-agnostic frame (engineering standard); discoverability. |

## Open questions for the refinement

Material for the platform refinement [#107](https://github.com/AndriiZakopets/pet-game/issues/107) and the global one [#106](https://github.com/AndriiZakopets/pet-game/issues/106).

1. **Create first or configure first?** Should "create room" skip the settings form and open the lobby with defaults, letting the host adjust there (reference), or keep the form before create (#44 today)? Recommendation: create first, form in the lobby.
2. **Do we keep a separate game page?** The reference has none, only a details popover on the game card and rules pages. Keep `/<locale>/games/<id>` (#41) with one-click create from the catalog too, or drop it?
3. **Seat first or spectate first?** Joiners in the reference start as spectators and pick a team; ours take a seat. Which is the default, and is it per game?
4. **Is the ready-check per game?** Team and turn-based games in the reference start without one. Make the ready-check a game option (`requiresReady`), or keep it for every game?
5. **Who may start?** Host only (ours) or a game-defined player (the reference lets the turn player start)?
6. **Teams: platform or game?** Research 013 keeps teams inside the game. The reference puts team columns in the lobby itself. Should the lobby offer game-defined groups (teams) the platform renders, or stay seats-only?
7. **Extra host tools:** lobby lock and team shuffle: wanted in Phase C, later, or never?
8. **Hidden code / streamer mode:** wanted? The reference hides codes by default.
9. **Per-game rules pages and a first-time guide:** platform features (a rules route and a "seen" flag per game) or game content only?
10. **Home-page counters** (players online, active rooms): wanted, given they need a cheap global count?
11. **Leave confirmation** during a running game: always, or only for seated players?

## Sources

All accessed 2026-12-08.

- The product, played as a guest in Playwright: <https://pidval-bgames.com.ua/>, one room at `/<game>/<CODE>`, the rules index <https://pidval-bgames.com.ua/rules>. Every **[observed]** item.
- The home page's own text (fetched separately): the games are free, need no registration and show no ads; the site is in Ukrainian; a host creates a room and shares a link or a code, and friends join from a phone or a computer. <https://pidval-bgames.com.ua/>
- A rules page states that the host sets the number of rounds and the time per round, typically 60 seconds: <https://pidval-bgames.com.ua/rules/alias>
- An Android app exists under the site's name in the board-games category; its description, install count, data-safety section and whether it shares rooms with the website could not be retrieved (*unverified*): <https://play.google.com/store/apps/details?id=com.pidval.app>
- **Not found** (*unverified*): the privacy policy text (it opens in a panel on the home page and is not at `/privacy` or `/privacy-policy`), who runs the site, launch date and popularity (two web searches returned nothing relevant), per-game player limits, and what the paid supporter levels unlock beyond the items seen in the room.
