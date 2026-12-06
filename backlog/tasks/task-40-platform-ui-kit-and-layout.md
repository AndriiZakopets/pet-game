---
id: task-40
title: Build the accessible platform UI kit, page layout and privacy page
status: To Do
phase: C
labels: [platform, web, a11y, i18n]
dependencies: [task-12]
created: 2026-12-06
---

## Goal

Every platform page after the walking skeleton is built from the same small set of accessible pieces. Give `apps/web` a page layout (header with language switcher and nickname slot, main landmark, footer), a minimal UI kit on React Aria Components (button, link, text field, dialog, toast, spinner, visually hidden text) and one live-region announcer that pages call to announce changes that matter (player joined, game starting, errors). Ship the privacy page the security standard requires, in both locales.

## Context

- `docs/standards/accessibility.md` (platform UI rules 1–9, verification)
- `docs/standards/i18n.md`, `docs/standards/security-privacy.md` → Personal data (privacy page)
- `docs/adr/0006-stack.md` → Platform UI (React 19, React Aria Components, Vite)
- task-12 (the shell page, router, e2e and axe setup it delivers)

## Deliverables

- Layout and UI kit components in `apps/web` (or a `packages/ui` package if task-12's layout suggests one), each with unit tests and a usage note in the package README
- `announce(messageId, values)` live-region service with polite and assertive levels
- Light and dark themes from `prefers-color-scheme`, design tokens with contrast checked
- `/<locale>/privacy` page with uk and en copy
- e2e: axe run and keyboard walkthrough of the layout and privacy page

## Acceptance criteria

- [ ] WHEN any page renders THE SYSTEM SHALL show header, main and footer landmarks, a skip link as the first focusable element, and a visible focus indicator on every control.
- [ ] WHEN a page calls `announce` THE SYSTEM SHALL put the localized message in a live region that a screen reader reads (checked by an e2e assertion on the live region's text).
- [ ] Text tokens meet 4.5:1 and UI component tokens 3:1 contrast in both themes (a unit test computes the ratios from the tokens).
- [ ] At 320 CSS px width and 200% zoom no content is lost and nothing scrolls horizontally (Playwright viewport test).
- [ ] The privacy page states what is stored (nickname, `playerId`, token hash in room records, 24-hour deletion, IP addresses used only in memory, as a daily-salted hash, for rate limits (task-51, ADR-0013)) in uk and en; no string is hard-coded (`formatjs verify` passes).
- [ ] axe reports zero AA violations on every page touched.

## Notes

- Keep the kit small: add a component when a second page needs it.
- Toasts must not steal focus and must stay long enough to read (or until dismissed).
- If task-12 already delivered part of this (layout, switcher), check those criteria off with evidence instead of rebuilding.

From ADR-0013 (Accepted 2026-12-06):
- The privacy page has the ten required parts of research 010 → section 5 (operator and contact, data collected, device storage, purposes and legal basis, retention, processor and location, rights, no analytics/ads/sale/automated decisions, audience, change history). Contact address, audience and legal-basis wording are chosen when the page is drafted. No cookies, no analytics script; IPs are used only in memory for rate limits.
