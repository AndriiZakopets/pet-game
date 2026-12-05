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

- Automated axe checks in end-to-end tests of every platform page; zero violations at AA.
- Keyboard-only walkthrough of the main flows (create room, join by code, switch language, start game) in e2e tests.
