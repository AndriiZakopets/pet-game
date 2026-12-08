# 017: The reference site's games and mechanics

- Issue: #124
- Date: 2026-12-08
- Outcome: research input only, no ADR. Findings feed the second-game refinement [#109](https://github.com/AndriiZakopets/pet-game/issues/109), the global refinement [#106](https://github.com/AndriiZakopets/pet-game/issues/106) and the word-game tasks #83–#86 and #89–#96.

## Question

What games does the reference site ([pidval-bgames.com.ua](https://pidval-bgames.com.ua/), `docs/VISION.md` → References) offer, and how does each one play? In particular, how does its Alias-style word game work in detail? What patterns do the games share? How would each one fit our platform (ADR-0017 sync kits, the game contract #43)? Which ideas are worth keeping for later games?

The site's platform flow (catalog, rooms, joining) is the subject of #123; this report touches it only where a game depends on it.

## Constraints that matter here

| Constraint | Source | What it means here |
|---|---|---|
| Original content only | AGENTS.md → Conventions, VISION → References | We record mechanics, rules and flow in our own words. No game titles, rule wording, word lists, pack names, art or branding of the site go into the repository; games are identified below by genre and, where the site says so itself, by the public board game they follow. URLs are citations only. |
| Event-driven games run on the standard pool with `sync-event` | ADR-0017 | The fit section checks every game against that kit and flags what it cannot carry. |
| Platform core stays game-agnostic | `docs/standards/engineering.md` | Teams, roles, eliminations and voting are game rules, not platform concepts (research 013 → section 7). |
| Server is authoritative; hidden information never leaves the server | `docs/standards/security-privacy.md` | Most of these games are about hidden information, so per-seat `view`s matter more than anything else. |
| Non-goals: public matchmaking, user-generated content; voice is only a later idea | VISION → Non-goals; ROADMAP → Phase E | Features of the reference that depend on these are noted as gaps, not adopted. |
| Proportionate | VISION → Proportionate security and process | Enough for the refinement sessions, not a thesis. |

## Method

- Read the site's rules index and the rules page of every game that has one, the home page catalog with its short descriptions, the quiz page and the Alias-style game's landing page, on 2026-12-08.
- Opened one Alias-style room as a guest (nickname only, no account), read its five-page tutorial, its host settings and its word-pack picker, then left. No game was started: a game needs at least two teams with players, and starting rooms with fake players would spam the site.
- A `source-fetcher` pass read the sitemap, `robots.txt` and the Wikipedia pages for the public Alias and Codenames rules for comparison.
- No screenshots, word lists or pack contents were saved. Facts not confirmed on a page are marked *unverified*.

## 1. Catalogue

The home page lists 17 games on 2026-12-08 [home]; rules pages exist for 14 of them plus a separate page for the quiz [rules]. Every one is a browser party or board game for friends in one room, joined by a short code [home]. The site names several of them after the public games they follow; others are its own variants.

| # | Genre (our description) | Players | Round structure | What makes it fun with friends | Source |
|---|---|---|---|---|---|
| 1 | **Economic board game** (follows Monopoly) | 2–6, others watch | Dice turns on a 40-cell board with a turn timer (30, 60 or 90 s); buy, auction, rent, build; bankrupt players are out | Trading and bluffing, the long arc of one player winning; public or private rooms | [r-1] |
| 2 | **Clue grid** (follows Codenames) | two teams; count *unverified* | A captain per team gives a one-word clue and a number; teammates vote on a card of a 5×5 grid; up to number + 1 guesses | Team discussion around one clue; the instant-loss card | [r-2] |
| 3 | **Team word explaining** (follows Alias) | min 4, two or more teams | Teams alternate; one explainer per turn against a timer; +1 guessed, −1 skipped | Loud, fast, easy to learn; the reference for our second game (section 2) | [r-3], [alias] |
| 4 | **Buzzer quiz** (follows the "own game" quiz format, imports its `.siq` packs) | 2–24, up to 8 teams | A board of topics and prices; a host reveals a question, the first buzz answers; a final with secret bets | Speed and risk: a wrong answer costs the same as a right one earns | [r-4] |
| 5 | **Survival debate and vote** | min 5 | Everyone has a hidden profile (job, health, hobby, phobia, luggage, …) and two action cards; each round every player reveals one trait, then all vote one player out until the survivors fit the shelter | Arguing for yourself with absurd traits; a game master can bend the rules | [r-5] |
| 6 | **Who am I** (guess your own hidden character) | *unverified* | Players assign each other a character everyone but its owner sees; the active player asks yes/no questions until three "yes" or one "no" | Deduction plus the fun of choosing characters for friends | [r-6] |
| 7 | **Mafia** (hidden-role day and night) | 6–15 (city rules) or 8–12 (sports rules), plus a narrator | Night: hidden roles act; day: speeches in turn, nominations, defence, vote | Social deduction and table talk; two rule sets and a custom one | [r-7] |
| 8 | **Association board** (the site says it follows So Clover!) | min 2 | Everyone writes one-word clues linking pairs of words on their own board; another player rebuilds it from shuffled cards plus decoys, two attempts; pairs score together | Clever clues for one specific friend; a quiet puzzle between loud games | [r-8] |
| 9 | **Secret-rule sorting**: an expert knows hidden rules for three overlapping rings; players place word cards into zones and try to empty their hand first | *unverified* | *unverified* (no rules page) | Inductive reasoning about a hidden rule | [home] |
| 10 | **Hot potato with categories** | *unverified* | A hidden timer (15–50 s) runs while players name a word in a category and pass; each valid word adds 2 s; whoever holds it at zero is out; rounds capped at 2 min | Panic and laughter; any player can foul a bad word, three fouls eliminate | [r-10] |
| 11 | **Shape collage guessing**: an explainer silently builds the word from simple paper shapes on a shared table; others guess aloud or by text | min 2 | Explainer picks one of nine words (easy 1, medium 2, hard 3 points); guesser and explainer both score; whoever guessed explains next | Creative and silly; a time-lapse replay of the collage after each round | [r-11] |
| 12 | **Code words** (follows Decrypto) | two teams; count *unverified* | Each team has four secret words; an encoder gets a three-digit code and gives three clues; own team decodes, the rival intercepts from round 2; two intercepts win, two misses lose; 8 rounds then tie-break | Building a shared private language the rival slowly cracks | [r-12] |
| 13 | **Spy at a location** (follows Spyfall) | *unverified*; 1+ spies | Everyone but the spies knows the location; players question each other; any player may call a vote (60 s cooldown); the spy may guess the location at any time | Bluffing with vague answers; short rounds | [r-13] |
| 14 | **Drawing, two modes**: one host knows a character and everyone draws to guess it; or everyone draws a secret word in turns on one canvas while one player does not know it and must blend in | *unverified* | Mode 1: rotating host, guesses in chat with fuzzy matching, gallery at the end. Mode 2: turns on a shared canvas, then a vote; the odd one out has three guesses | Drawing badly together; the impostor twist | [r-14] |
| 15 | **Letter-by-letter contact**: a leader picks a secret word and reveals its first letter; players give spoken hints to each other and try to type the same word at once within 10 s, while the leader tries to intercept; each successful contact reveals another letter | *unverified* | Contacts queue; a team wins by hitting the secret word; ranked mode has a 5-minute game clock, casual mode none | Mind-reading moments when several friends type the same word | [r-15] |
| 16 | **Secret-government hidden roles** (follows Secret Hitler) | *unverified* | *unverified* (no rules page); description: one side hunts the other's hidden members while the hidden side tries to bring its leader to power | Bluffing and accusation | [home] |
| 17 | **Hidden-role card duel** in a crime setting: an open mayor and hidden roles; draw, equip weapons with ranges, shoot, set traps; teams win by eliminating the others | *unverified* | Turn-based card play around a circle with distance | Bang!-style card combat with hidden loyalties (our reading, *unverified* that it follows Bang!) | [r-17] |

The home page also shows a live count of players online and active rooms, a random-game button and a "new game" badge [home].

## 2. The Alias-style game in depth

Sources: rules page [r-3], landing page [alias], and what the room itself showed on 2026-12-08 [room]. "Room" facts were read from the host's settings panel, its tooltips and the built-in tutorial; none were seen in a running game.

### Setup and teams

- A new room opens with two empty teams and every member listed as a spectator; a member joins a team with one click and can step back to watching [room].
- The host sets the number of teams: 1, 2, 3 or 4 (default 2) [room]. What a one-team game does is *unverified* (probably practice or co-op).
- The host can shuffle members into teams and lock the lobby [room]. Custom team names and colours are reserved for a paid supporter tier [room].
- Minimum 4 players (two teams of two); 6–10 suggested; no upper limit is stated [alias].

### Turn order and roles

- Teams alternate turns; inside a team the explainer rotates [r-3], [alias].
- Roles: the **explainer** sees the word and explains it; the rest of the team **guesses** aloud [r-3]. Whether players of other teams (**watchers**) see the word is *unverified*.
- A round counts only when the turn order returns to the team that started, so every team gets the same number of turns [r-3].

### Timer

- Turn length is a host setting from 10 to 180 s, default 60 s [room].
- No pause, extra time or untimed option was seen [room]; their absence is *unverified* since no game ran.

### Marking, skipping and penalties

- The explainer presses "guessed" (+1 point, the next word appears at once) or "skip" (−1 point) [r-3], [room tutorial].
- The tutorial lists an optional rule that the first skip costs nothing [room tutorial]; no such setting is in the host panel, so how it is turned on is *unverified*.
- Explaining rules, all honor-based: no word sharing a root with the target (not even part of it), no translation into another language, no spelling or letter hints [r-3], [room tutorial]. The tutorial ends with a small interactive exercise where the player picks the one allowed explanation out of three [room tutorial].

### Final word

- A host toggle, **off by default**: when the time runs out the current word stays in play and **any team** may claim it [room]. How a claim is made and scored is *unverified*.

### Turn review

The issue's "review and disputes" maps to the turn review (GLOSSARY).

- After the timer, a review phase lets the team change the status of any word from the turn; the score follows the edited marks [r-3], [alias]. Who may edit (explainer only, or anyone) is *unverified*. There is no separate dispute or vote step [r-3].

### Scoring and ending

- +1 per guessed word, −1 per skipped word [r-3].
- The host panel sets a **target score**: 10 to 100, default 30 [room]. The rules page instead says the team with most points after an agreed number of rounds wins, and the tutorial says the same [r-3], [room tutorial]. The two pages disagree; most likely the target score is current and the rounds text is older (*unverified*). How a team reaching the target mid-round is handled, and the tie-break, are *unverified*.
- A "restart" control resets the game [room].

### Settings (host panel, 2026-12-08)

| Setting | Range | Default |
|---|---|---|
| Number of teams | 1–4 | 2 |
| Turn length | 10–180 s | 60 s |
| Target score | 10–100 | 30 |
| Final word (any team may claim it) | on / off | off |
| Word pack | three built-in difficulty packs or another pack | easy |

Also in the panel: copy or hide the room code, lobby lock, shuffle, restart, a streaming-service link and colour options [room].

### Word packs and categories

- Three built-in packs by difficulty: easy (≈ 3,100 words), medium (≈ 7,300) and hard (≈ 6,700) [room]. The tutorial describes them as everyday words up to abstract concepts [room tutorial].
- About 35 more packs made by players, from 25 to about 2,000 words each: English vocabulary, films, game and film characters, brand-like names, professions, a list of medicines, school, seasonal themes and an adult pack, among others [room]. Several are clearly unfinished (an empty pack, test packs, duplicated content), so player-made packs are not reviewed before they appear [room].
- Anyone can propose a pack ("add pack"); the tutorial asks for custom pack ideas through the developer's chat server [room tutorial].
- English-language packs are offered in the same picker as the Ukrainian ones, in a room whose interface is Ukrainian; the pack's language is chosen with the pack, separate from the interface [room].
- The host **can change the pack at any moment of the game** [room tutorial].
- There are no categories inside a pack and no difficulty mix within a game: difficulty is chosen by choosing the pack [room].

### Disconnects and late joiners

- Not documented for this game; behaviour is *unverified*. Other games on the site do document it (section 3).

### What we take and what we change

Compared with the recommendations already in #83 (decided by agent 2026-12-06, owner to confirm):

| Point | Reference | Our current recommendation (#83) | Note for #109 |
|---|---|---|---|
| Teams | 1–4, join by click, host shuffle and lock | 2–4, game-owned team step after start, auto-balance, shuffle (#83), host lock (#89) | Same shape. A one-team mode is new. |
| Turn length | 10–180 s, default 60 | 30–180 s plus untimed and extra time (#94) | Ours is more accessible; keep. |
| Skip | −1, optional first skip free | free by default, host may set −1; owner wants free skips on/off with a count | Reference is harsher by default. |
| Final word | off by default; any team may claim | on, 10 s, explaining team only | Different rule; owner question. |
| Review | team edits any word after the turn | explainer flips marks, everyone sees live, auto-confirm after 30 s | Close; we add a timeout so the game never stalls. |
| Game end | target score (10–100, default 30); rules text says rounds | rounds by default, target score later; owner wants both | Owner already wants both; pick defaults. |
| Packs | three difficulty packs; ~35 unreviewed player packs; pack switchable mid-game | curated uk and en packs, difficulty mix, deck fixed at start (#85, #86) | Keep curation (UGC is a non-goal); mid-game switch conflicts with the fixed deck. |
| Explaining rules | no same root, no translation, no spelling; honor-based | same, honor-based (#83 trust model) | Same. |
| Onboarding | five-page tutorial with an interactive "pick the allowed hint" exercise | "how to play" panel (#95) | Worth borrowing as a mechanic, in our own words. |

## 3. Shared patterns

- **Rooms and lobbies.** Every game uses the same room shape: a short code (4 characters, letters) in the URL under the game's path, guest entry by nickname or sign-in, members listed as spectators until they take a seat or team, a host with a settings panel, lobby lock and restart [room], [r-8], [r-11]. Flow details: #123.
- **Late joiners take part at the next boundary.** The association board seats a late joiner at once with a board from the next round; the shape collage lets them guess in the current round [r-8], [r-11]. The quiz keeps a player's seat, score and turn for the whole game after a drop [r-4].
- **An absent key player pauses, then the round closes.** In the shape collage the round pauses up to 45 s when the explainer drops, resumes with the time left, or closes without points; the host may close it early [r-11].
- **Host as referee.** Hosts can revive an eliminated player [r-10], appoint a separate game master with an undo of one step [r-5], choose the next explainer [r-11], or run Mafia as a narrator who sees all roles and does not vote [r-7].
- **Timers.** Turn timers set by the host (Alias-style, Monopoly 30/60/90 s), phase timers (code words 1:30 per phase), a hidden random timer (hot potato), a game clock (contact ranked mode), and timers that extend on action (+2 s per word, +10 s per auction bid) [r-3], [r-1], [r-12], [r-10], [r-15]. A missed turn is played by the server (Monopoly: three in a row and the player is out) [r-1].
- **Turn passing.** Fixed random order (Monopoly), round-robin explainer (Alias-style), "whoever guessed goes next" (shape collage), a start position that shifts each round (survival vote, Mafia) [r-1], [r-3], [r-11], [r-5], [r-7].
- **Hidden information everywhere.** Secret word for one role (Alias-style, collage, contact), a key only captains see (clue grid), hidden roles (Mafia, spy, secret government, card duel), hidden profiles (survival vote), a character visible to all but its owner (who am I), one player who lacks the word (drawing mode 2, spy).
- **Voting.** Team consensus with a short confirmation (code words: everyone agrees, then 5 s to lock), team card votes shown live (clue grid), majority votes with a cooldown (spy: > 50%, one call per player per 60 s), vote with re-vote on a tie and a random pick after a second tie (survival vote), formal nominations (Mafia) [r-12], [r-2], [r-13], [r-5], [r-7].
- **Peer policing instead of server judgement.** Fouls any player can give by clicking a word in the history, three eliminate (hot potato); other players confirm a "who am I" guess; the Alias-style review [r-10], [r-6], [r-3].
- **Server-checked text answers with typo tolerance** in the collage and drawing games; the quiz takes the first buzz on the server, not the client [r-11], [r-14], [r-4].
- **Scoring screens.** A between-round reveal (every board shown as meant and as solved; a time-lapse of the collage; a mini gallery of drawings), then the final ranking with shared victory on a tie and "play again" or "back to lobby" for the host [r-8], [r-11], [r-14].
- **Voice is assumed but not provided.** Most games expect the group on a voice call; the contact and quiz rules mention a voice channel on a chat service; the collage and quiz offer a typed-answer mode for those without voice [r-15], [r-4], [r-11]. A webcam toggle exists in the room (what it does is *unverified*) [room].

## 4. Fit with our platform

All 17 games are **event-driven**: state changes on a player action or a timer, and none needs the realtime VM. 15 fit `sync-event` on the **standard pool** (ADR-0017) as designed. The drawing game (stroke streaming) and the shape collage (action rate) **do not fit the kit as designed** (owner, 2026-12-08; section 6). Teams, roles, eliminations and votes are game state, in line with research 013 → section 7.

How the contract (#43, ADR-0017 → Game contract) maps:

- `players { min, max }` from the table in section 1; `joinInProgress` allowed, with the game seating a newcomer at its next boundary (the reference's own pattern).
- `view(state, seat)` carries all hidden information; `view(state, 'spectator')` must never show a secret, and eliminated players need a decision per game (stay seated with an "out" view, or watch everything).
- `timers(state)` covers every timer in section 3, including hidden and extending ones: the deadline is state, the shell schedules it.
- `isSafePoint`: between turns (word games, clue grid, Monopoly), between phases (Mafia day and night, code words), between rounds (survival vote, hot potato).
- `seatHoldMs` and `seatVacated` give the "pause, then close the round" pattern without platform presence events.

| Game | Kit / pool | Contract notes | Capability we do not plan yet |
|---|---|---|---|
| Team word explaining | `sync-event` / standard | Our second game (#89–#96) | Voice (honor-based play over an outside call) |
| Clue grid | `sync-event` / standard | Walkthrough in research 013 → section 7; team votes are actions | none |
| Code words | `sync-event` / standard | Two simultaneous team phases; consensus with a 5 s lock as timers | none |
| Spy at a location | `sync-event` / standard | Free-text location guess matched by the server | none |
| Who am I | `sync-event` / standard | Players type characters for each other | Free text from players shown to others: needs the nickname-style filter (security-privacy) |
| Hot potato | `sync-event` / standard | Hidden random timer; fouls as actions | Category content per locale |
| Contact | `sync-event` / standard | Many concurrent cards in a queue; 10 s windows | Voice is central to the hints |
| Association board | `sync-event` / standard | Pairing of boards across players; drag and rotate is client-only until "check" | none |
| Secret-rule sorting | `sync-event` / standard | Rules hidden from all but the expert | none (rules *unverified*) |
| Shape collage | **does not fit `sync-event` as designed** (owner, 2026-12-08) / standard | Every shape move is an action; the guessers see the collage live | Higher action rate than the kit's rate limits assume; time-lapse needs the action log |
| Drawing, two modes | **does not fit `sync-event` as designed** (owner, 2026-12-08) / standard | Strokes streamed to others in near-real time | **Stroke streaming**: tens of points a second per artist; needs batching or a stream message outside `reduce` |
| Mafia | `sync-event` / standard | Narrator as a seat with a privileged view; long sessions | Voice; a narrator role outside the seat count |
| Survival vote | `sync-event` / standard | Game master with an undo of one step | GM role separate from host (game rule, fine) |
| Secret government | `sync-event` / standard | *unverified* rules | Licence check before any similar game (*unverified*: the original is published under a non-commercial share-alike licence) |
| Card duel | `sync-event` / standard | Many card rules; reactions out of turn | none, but large rules volume |
| Buzzer quiz | `sync-event` / standard | First buzz decided by the server's action order | **Synchronised media** (audio, video with a shared pause); **pack import** (user files); a host who only moderates |
| Economic board game | `sync-event` / standard | Long game; auctions with extending timers; public rooms | **Public room list** (VISION non-goal: public matchmaking) |

Platform capabilities the reference has and we do not plan: voice or video chat, an in-room text chat, a public room list, user-made content (word packs, quiz packs), streaming-service integration, a paid supporter tier, synchronised media, and a native mobile app (the site links an Android app [home]). None is planned: public matchmaking and user-generated content are VISION non-goals; voice and spectating are later ideas in ROADMAP → Phase E, still open for #106.

## 5. Candidate ideas for future games and mechanics

Input for the owner, **no commitments**. Ranked by fun with friends against build cost on our platform; every game would be our own design, name, words and look.

| Rank | Idea (our working description) | Fun with friends | Build cost | Why |
|---|---|---|---|---|
| 1 | **Spy at a location**: one or more players lack the shared secret and bluff | high | low | Short rounds, 4–10 players, little content (a list of places with roles), simple views and one vote |
| 2 | **Clue grid** (team clue and grid) | high | low–medium | Already walked through in research 013; reuses the word game's packs and team step |
| 3 | **Code words**: teams give clues to a secret code while rivals intercept | high | medium | Reuses word packs and teams; two simultaneous phases |
| 4 | **Hot potato with categories** | high | low–medium | Very short rules; needs a category list per locale and a peer-foul rule |
| 5 | **Who am I** | medium–high | low | Content comes from the players; needs a text filter |
| 6 | **Impostor drawing** (everyone draws, one does not know the word) | high | high | Stroke streaming does not fit `sync-event` as designed; a canvas UI; strong accessibility work |
| 7 | **Association board** | medium | medium–high | Drag-and-rotate UI; pairs scoring is a nice twist |
| 8 | **Hidden-role day and night** (Mafia-like) with a narrator | high for big groups | medium | Needs 6+ players and voice; long sessions |
| 9 | **Buzzer quiz** | high | high | Fair buzzer is easy; question content, media and import are not |
| 10 | **Long economic or card games** (board trading, card duels) | medium | high | Large rules volume; trade-dress risk for close copies |

Mechanics worth reusing in any game: an interactive tutorial that ends with a one-question check; a between-round replay (time-lapse) or "as meant vs as solved" reveal; whoever guessed goes next; consensus voting with a short lock-in window; peer fouls instead of server judgement for honor rules; typo-tolerant typed answers as the alternative to voice; timers that extend on each action.

## 6. Open questions for the refinement sessions

For #109 (second game):

1. **Final word:** keep our rule (explaining team only, 10 s window) or the reference's (any team may claim, off by default)?
2. **Skip cost default:** free with a per-round count (owner's 2026-12-06 setting), or −1 like the reference?
3. **Game end defaults:** target score (reference: 30, range 10–100), rounds, or both with "whichever comes first"? What happens when a team reaches the target mid-round: finish the round so every team has equal turns?
4. **One-team mode:** offer 1 team as a practice or co-op mode, or keep 2–4 teams?
5. **Turn length range:** start at 10 s like the reference or 30 s as in #83 (plus untimed and extra time from #94)?
6. **Who edits the review:** the explainer only (#83) or the whole explaining team?
7. **Changing the pack mid-game:** allow it (reference) or keep the deck fixed at start (#85)? Allowing it needs a deck redraw rule and touches the snapshot.
8. **Difficulty:** one pack per difficulty (reference) or a mixed deck by default (#83)?
9. **Player-made packs:** confirm they stay out (VISION non-goal: user-generated content); the reference shows the quality cost.
10. **Typed guesses** as an accessibility and no-voice mode (the reference offers typing in two other games): v1 or later?
11. **Interactive tutorial** with a "pick the allowed hint" check: in scope for #95?

For #106 (global):

1. Which candidate games (section 5) should be named as the next ones, if any, and in what order?
2. Do we ever want voice or an in-room text chat? Several reference games assume voice; ours rely on an outside call (#83).
3. Is a game-master role (narrator, referee with undo) a platform concept or always a game rule? This report recommends a game rule.
4. ~~Should the platform plan for higher-rate event games (drawing, live collage) in the `sync-event` kit?~~ **Decided (owner, 2026-12-08):** these two don't fit the kit as designed; revisit only if we ever build them.
5. Confirm that the reference's public room list, user-made packs, synchronised media, paid supporter tier and streaming integration stay out of scope.

## Sources

All accessed 2026-12-08. The site's pages are server-rendered; their text was read in a guest browser session.

- [home]: home page and catalog: https://pidval-bgames.com.ua/
- [rules]: rules index: https://pidval-bgames.com.ua/rules
- [r-1]: rules page of game 1 in section 1: https://pidval-bgames.com.ua/rules/monopoly
- [r-2]: rules page of game 2 in section 1: https://pidval-bgames.com.ua/rules/codenames
- [r-3]: rules page of game 3 in section 1: https://pidval-bgames.com.ua/rules/alias
- [r-4]: quiz page (game 4 in section 1): https://pidval-bgames.com.ua/quiz (the game itself runs on a separate subdomain, not visited)
- [r-5]: rules page of game 5 in section 1: https://pidval-bgames.com.ua/rules/bunker
- [r-6]: rules page of game 6 in section 1: https://pidval-bgames.com.ua/rules/whoami
- [r-7]: rules page of game 7 in section 1: https://pidval-bgames.com.ua/rules/mafia
- [r-8]: rules page of game 8 in section 1: https://pidval-bgames.com.ua/rules/chipset
- [r-10]: rules page of game 10 in section 1: https://pidval-bgames.com.ua/rules/bomba
- [r-11]: rules page of game 11 in section 1: https://pidval-bgames.com.ua/rules/picto
- [r-12]: rules page of game 12 in section 1: https://pidval-bgames.com.ua/rules/decoder
- [r-13]: rules page of game 13 in section 1: https://pidval-bgames.com.ua/rules/spy
- [r-14]: rules page of game 14 in section 1: https://pidval-bgames.com.ua/rules/drawing
- [r-15]: rules page of game 15 in section 1: https://pidval-bgames.com.ua/rules/contact
- [r-17]: rules page of game 17 in section 1: https://pidval-bgames.com.ua/rules/noir
- [alias]: the Alias-style game's landing page: https://pidval-bgames.com.ua/alias (read by the source-fetcher)
- [room]: one guest room of the Alias-style game, created and left on 2026-12-08 (`https://pidval-bgames.com.ua/alias/<code>`); host settings panel, tooltips and pack picker. [room tutorial]: its built-in five-page tutorial.
- Sitemap and crawl rules: https://pidval-bgames.com.ua/sitemap.xml, https://pidval-bgames.com.ua/robots.txt
- Public Alias rules for comparison: https://en.wikipedia.org/wiki/Alias_(board_game)
- Public Codenames rules for comparison: https://en.wikipedia.org/wiki/Codenames_(board_game)
