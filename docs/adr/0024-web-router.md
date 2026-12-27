# ADR-0024: Router for the platform web shell: React Router in declarative mode

- **Status:** Accepted (2026-12-08)
- **Date:** 2026-12-08
- **Research:** none; the measurements below were made in #137 with the shell's own build.
- **Changes:** ADR-0006 → fills its deferred "Router chosen in task-12" (Platform UI) and closes that follow-up; its status line gets `Amended by ADR-0024: router`.

## Context

ADR-0006 picked React 19 on Vite 8 as a static SPA and left the router to the walking skeleton (#28, slice [#137](https://github.com/AndriiZakopets/pet-game/issues/137)). What the shell needs from a router:

- **Locale in the URL.** Every page lives under `/<locale>/` (GLOSSARY → home page): `/<locale>/`, a game's page `/<locale>/games/<id>` ([#259](https://github.com/AndriiZakopets/pet-game/issues/259)) and the invite link `/<locale>/join/<code>`. A path without a shipped locale redirects to the same path under the picked one.
- **Client-side navigation** so the language switch changes the URL without a reload (`docs/standards/i18n.md` rule 5).
- **A lazy game bundle on the game route** (ADR-0006). `React.lazy` does this with any router.
- **No data loading through the router.** Rooms talk to the room server over WebSocket or WebRTC (ADR-0017); there are no per-page HTTP loaders to run before render.
- **Small.** ADR-0006 expects about 66 KB gzip for React and keeps "switch to Preact if the shell's KB budget can't be met" as a revisit trigger; the budget itself is [#102](https://github.com/AndriiZakopets/pet-game/issues/102)'s.
- **Agents write most of the code**, so a well-known API with good docs and types matters.

Measured on 2026-12-08: Vite 8.4.1 production build of a minimal page (React 19.3.1 + react-dom, one route with a locale parameter, `useParams`, `useNavigate`, `useLocation` and a redirect), gzip of the JavaScript, minus the same page with no router (65.8 KB).

## Options considered

1. **React Router 8 in declarative mode** (`BrowserRouter`, `Routes`, `Route`): +13.0 KB gzip. MIT, maintained by the Remix team at Shopify, the router agents know best, React Aria documents its integration. Its data mode (loaders, actions) stays available in the same package if it is ever needed.
2. **React Router 8 in data mode** (`createBrowserRouter`): +30.0 KB gzip. Loaders, actions and pending states the shell has no use for (see Context).
3. **TanStack Router 1.x**: +25.2 KB gzip. Fully typed routes and search parameters; a larger, more complex API (route trees, a code generator for file routes).
4. **wouter 3.x**: +2.5 KB gzip. Covers parameters, nesting and redirects; `Unlicense`, a single maintainer, less agent familiarity.
5. **No library** (a few lines over the History API): 0 KB, but every later need (nested layouts, scroll handling, relative links) becomes our code.

All options are free ($0/month).

## Decision

- The platform web shell (`apps/web`) routes with **React Router 8 in declarative mode**: `BrowserRouter` with `Routes` and `Route` elements, hooks `useParams`, `useNavigate`, `useLocation`, `<Navigate>` for redirects and `<Link>` for internal links. Data-mode APIs (`createBrowserRouter`, loaders, actions) are not used.
- Every page route sits under the `/:locale` layout route; unknown paths under a locale show the localized not-found page; any other path redirects to the same path under the picked locale (`apps/web/src/locales.ts` → `localizedPath`, `pickLocale`).
- Game bundles load with `React.lazy` on their route.
- When React Aria links are used, the shell wraps the app in React Aria's `RouterProvider` with React Router's `navigate` and `useHref`.

## Consequences

- **Easier:** the API every agent knows; redirects, nested layouts and splat routes out of the box; a path to data mode without changing library.
- **Harder:** about 10 KB gzip more than wouter. If [#102](https://github.com/AndriiZakopets/pet-game/issues/102)'s budget for the shell cannot be met, wouter is the first swap: the router is used in `apps/web/src/shell.tsx` and `LanguageSelect.tsx` only.
- **Follow-ups:** none beyond #102 setting the budget.
- **Revisit if:** the shell's KB budget fails because of the router; or React Router drops declarative mode.

## Owner's verdict

- **2026-12-08, on PR [#146](https://github.com/AndriiZakopets/pet-game/pull/146) (relayed to the agent):** accepted, "keep React Router (declarative mode)". Owner question 1 (React Router declarative / wouter / TanStack Router): option (a), React Router 8 in declarative mode, as recommended.
