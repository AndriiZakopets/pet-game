# Accessibility

## Platform UI (catalog, lobby, menus, settings): WCAG 2.2 level AA

1. Fully operable with keyboard only; visible focus indicator; logical focus order; no keyboard traps.
2. Semantic HTML first; ARIA only where semantics are missing.
3. Color contrast ≥ 4.5:1 for text, ≥ 3:1 for UI components and large text.
4. Information never conveyed by color alone.
5. Every control has an accessible name; every image has meaningful or empty `alt`.
6. Dynamic changes that matter (player joined, game starting, errors) are announced via live regions.
7. Respects `prefers-reduced-motion` and `prefers-color-scheme`.
8. Usable at 200% zoom and 320 CSS px width without loss of content.
9. Touch/pointer targets ≥ 24×24 CSS px.

## Games: accessibility baseline

Canvas games cannot meet WCAG wholesale; each game meets this baseline instead:

1. **No flashing more than 3 times per second** (photosensitive seizure safety).
2. Remappable controls; keyboard and gamepad both supported.
3. Colorblind-safe palettes; players and objects distinguishable by shape or pattern too, not color alone.
4. Reduced-motion option (screen shake, parallax, particle intensity).
5. Important sounds have a visual cue.
6. Game can be paused or a player can step away without breaking the round for others, where the game design allows.
7. Menus and HUD rendered as HTML where practical, so the platform UI rules apply.

## Verification

Where each check runs: ADR-0011 (Accepted 2026-12-06).

- **Lint:** every `jsx-a11y` rule oxlint implements, at error, on `apps/web` and game `client` packages. Disabling one needs a reason comment (`engineering.md` → Lint and format).
- **axe** (`@axe-core/playwright`) with tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` on every platform route × `uk`, `en` × light, dark. Zero violations; no global rule disables; a single-element exclusion names an issue (`#N`). Runs today on the home page (both locales, both schemes, with the language list open, and with field errors), a game's page (both locales, both schemes, with a field error), the not-found page, the invite page and the lobby (both locales, both schemes), a room with the probe squares running, and a finished round's results and the in-game menu (`uk`, one colour scheme each), not yet in Firefox ([#150](https://github.com/AndriiZakopets/pet-game/issues/150)) (`apps/web/e2e/shell.spec.ts`, `apps/web/e2e/catalog.spec.ts`, `apps/web/e2e/rooms.spec.ts`, `apps/web/e2e/game.spec.ts`, `apps/web/e2e/results.spec.ts`, `apps/web/e2e/menu.spec.ts`, CI `e2e`).
- **Keyboard-only walkthrough** of the main flows (create room, join by code, switch language, start a probe game) in e2e, with a visible focus indicator at every step.

### Platform UI

| Rule | Check | Status |
|---|---|---|
| 1: keyboard, focus, no traps | e2e keyboard walkthrough; `jsx-a11y` interaction rules | Now for the home page and the language switch (`apps/web/e2e/shell.spec.ts`, [#137](https://github.com/AndriiZakopets/pet-game/issues/137)); create room on a game's page and join by code with a visible focus indicator at every stop (`apps/web/e2e/rooms.spec.ts`, [#138](https://github.com/AndriiZakopets/pet-game/issues/138)); axe on the home page's catalog and a game's page, `uk` and `en`, light and dark (`apps/web/e2e/catalog.spec.ts`, [#259](https://github.com/AndriiZakopets/pet-game/issues/259)); start a probe game with Enter, after which the game field has focus and takes the arrow keys (`apps/web/e2e/game.spec.ts`, [#139](https://github.com/AndriiZakopets/pet-game/issues/139)); focus moves to a finished round's results and back to the game, and "Play again" is reached with Tab and pressed with Enter (`apps/web/e2e/results.spec.ts`, [#301](https://github.com/AndriiZakopets/pet-game/issues/301)); the in-game menu opens with Esc or its button, keeps focus inside while open, closes with Esc, Resume or a click outside and gives focus back to the game field, ignores a held Esc's auto-repeat, and closes when a round finishes so focus reaches the results (`apps/web/e2e/menu.spec.ts`, `apps/web/e2e/results.spec.ts`, [#262](https://github.com/AndriiZakopets/pet-game/issues/262)); [#98](https://github.com/AndriiZakopets/pet-game/issues/98) (lint) |
| 2: semantic HTML, ARIA only where needed | `jsx-a11y` ARIA rules; axe ARIA rules | [#98](https://github.com/AndriiZakopets/pet-game/issues/98), [#104](https://github.com/AndriiZakopets/pet-game/issues/104) |
| 3: contrast | axe `color-contrast` in light and dark | Now for the home, game, not-found, invite and lobby pages (`apps/web/e2e/shell.spec.ts`, [#137](https://github.com/AndriiZakopets/pet-game/issues/137); `apps/web/e2e/catalog.spec.ts`, [#259](https://github.com/AndriiZakopets/pet-game/issues/259); `apps/web/e2e/rooms.spec.ts`, [#138](https://github.com/AndriiZakopets/pet-game/issues/138)); the results section and the in-game menu in `uk` and one colour scheme, not in Firefox (`apps/web/e2e/results.spec.ts`, [#301](https://github.com/AndriiZakopets/pet-game/issues/301); `apps/web/e2e/menu.spec.ts`, [#262](https://github.com/AndriiZakopets/pet-game/issues/262)); every route: [#104](https://github.com/AndriiZakopets/pet-game/issues/104) |
| 4: not color alone | — | review-only |
| 5: accessible names, `alt` | axe; `jsx-a11y` `alt-text` and label rules | [#98](https://github.com/AndriiZakopets/pet-game/issues/98), [#104](https://github.com/AndriiZakopets/pet-game/issues/104) |
| 6: live-region announcements | e2e asserts the live region text for player joined, game starting and errors | Partly now: the lobby's live region names a player who joined or went away, and a missing room is an alert (`apps/web/e2e/rooms.spec.ts`, [#138](https://github.com/AndriiZakopets/pet-game/issues/138)); a finished round's results are announced, and the live region empties when the host plays again (`apps/web/e2e/results.spec.ts`, [#301](https://github.com/AndriiZakopets/pet-game/issues/301)); the full check: [#104](https://github.com/AndriiZakopets/pet-game/issues/104) |
| 7: reduced motion, color scheme | e2e with `reducedMotion: 'reduce'` and both color schemes emulated | [#104](https://github.com/AndriiZakopets/pet-game/issues/104) |
| 8: 200% zoom, 320 CSS px | e2e at 320 CSS px width: no horizontal scroll, no clipped content | [#104](https://github.com/AndriiZakopets/pet-game/issues/104) |
| 9: target size ≥ 24×24 | axe `target-size` (in `wcag22aa`) | [#104](https://github.com/AndriiZakopets/pet-game/issues/104) |

### Game baseline

Canvas content is invisible to axe and lint, so most of the baseline is **review-only**: each game's PR that touches visuals, audio or input states how it meets the affected items.

| Rule | Check | Status |
|---|---|---|
| 1: no flashing more than 3 times per second | — | review-only |
| 2: remappable controls, keyboard and gamepad | e2e: rebind an action in settings and play it with the new key | [#104](https://github.com/AndriiZakopets/pet-game/issues/104) (keyboard); gamepad review-only |
| 3: colorblind-safe, not color alone | — | review-only |
| 4: reduced-motion option | e2e: the option exists and persists; its effect is review-only | [#104](https://github.com/AndriiZakopets/pet-game/issues/104) |
| 5: visual cue for important sounds | — | review-only |
| 6: pause or step away without breaking the round | bot test where the game design allows (seat hold) | per game, Phase D |
| 7: menus and HUD in HTML | axe and lint then apply to them | review-only (that they are HTML) |

The probe squares (`games/probe/client`, test-only) meet rule 2 only partly: fixed keys (arrows or A/D/W, Space), and keys with Alt, Ctrl or Meta held stay the browser's; no remapping and no gamepad yet. Remapping comes with the settings in [#104](https://github.com/AndriiZakopets/pet-game/issues/104).

Hurtom's first client (`games/hurtom/client`, placeholder shapes until [#75](https://github.com/AndriiZakopets/pet-game/issues/75)) meets rule 2 only partly: fixed keys (arrows or A/D, ↑/W/Space to jump, E or ↓ to interact), keys with Alt, Ctrl or Meta held stay the browser's, a key held when the field loses focus is let go, no remapping and no gamepad yet ([#104](https://github.com/AndriiZakopets/pet-game/issues/104), [#76](https://github.com/AndriiZakopets/pet-game/issues/76)). Esc opens the in-game menu, which is HTML (rule 7: a modal dialog with focus kept inside, Esc to close, the controls and the players listed in text; axe-checked in `apps/web/e2e/menu.spec.ts`). Rule 3 partly: each player carries a seat number and a nickname as well as a colour, a plate or button is a bright cap on a dark base that sinks when it is on (a button's cap is rounded, a plate's square), a dotted line leads from each to the gate it opens and turns solid while it is on, a gate is slatted with a dashed frame where it has opened, and the exit zone is striped with a checkered top and a dashed frame; the help names the line and the exit zone. A greyscale screenshot of the demo keeps them apart ([#310](https://github.com/AndriiZakopets/pet-game/issues/310)); the full placeholder art is [#75](https://github.com/AndriiZakopets/pet-game/issues/75)'s.

## Sources

Accessed 2026-12-06.

- axe-core tags (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`): https://github.com/dequelabs/axe-core/blob/develop/doc/API.md
- oxlint rules, `jsx-a11y` plugin: https://oxc.rs/docs/guide/usage/linter/rules.html
- WCAG 2.2: https://www.w3.org/TR/WCAG22/
