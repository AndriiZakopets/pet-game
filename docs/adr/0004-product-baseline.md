# ADR-0004: Product baseline — browser, i18n, accessibility

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

Owner decisions at the vision stage (A0) that every later technical choice must respect.

## Decision

1. **Browser only**, desktop first, keyboard and gamepad. Mobile/touch is a later per-game adaptation; the foundation only requires that games consume input actions, not raw device events.
2. **Full internationalization from the first release**: Ukrainian (primary) and English, switchable at runtime, extensible to more locales. See `docs/standards/i18n.md`.
3. **Accessibility**: WCAG 2.2 AA for platform UI and a game accessibility baseline for games. See `docs/standards/accessibility.md`.
4. **Region**: closest Google Cloud region to Ukraine (`europe-central2`, Warsaw), unless research finds a cheaper region with acceptable latency.
5. **Scale guideline**: ~8 players per room, not a hard platform limit.

## Consequences

- The stack choice (task-2) must include an i18n library with ICU plural support and an accessible UI approach.
- The rendering choice must allow HTML overlays for menus and HUD.
