# ADR-0023: License policy: all rights reserved, permissive dependencies only

- **Status:** Accepted (2026-12-07, the owner's decision in chat, #35)
- **Date:** 2026-12-07
- **Research:** none; the owner narrowed #35 to this short ADR (`docs/VISION.md` → Proportionate security and process). Sources are listed below.
- **Changes:** none

Not legal advice: a friends-only pet project's working rules, checked against the license texts and summaries linked below.

## Context

The repository is private and has no license. Code and assets are about to arrive (Phase B, #28), so three questions need an answer now: what rights the project's own work carries, on what terms friends contribute, and which third-party licenses dependencies, fonts, art and audio may have. ADR-0008 keeps "make the repository public" as a fallback, so the answer must still hold then. A comparative report and a paid legal review are out of proportion for this project.

## Options considered

1. **Own work: all rights reserved (no license)**: nothing to maintain; a license can still be chosen later, while the owner holds the rights. Without a license, default copyright law applies and others may not use, copy, distribute or modify the work; if the repository were public, GitHub's terms would still let people view and fork it ([choosealicense.com: No license](https://choosealicense.com/no-permission/)). Chosen.
2. **Own work: a permissive (MIT, Apache-2.0) or copyleft (AGPL-3.0) license now**: decides a question nobody is asking while the repository is private. Rejected until the repository goes public.
3. **Contributions: DCO sign-off or a CLA**: protects a later relicense, but adds a step for a handful of friends. Rejected for now: no formal terms.
4. **Dependencies: permissive only vs. also copyleft**: GPL-3.0 requires the whole work to be licensed under the GPL when it is distributed, and the client bundle is distributed to every browser ([GPL-3.0](https://choosealicense.com/licenses/gpl-3.0/)). LGPL-3.0 keeps the library and its modifications under the LGPL and lets recipients replace or relink it, which a bundled, minified client cannot practically offer ([LGPL-3.0](https://choosealicense.com/licenses/lgpl-3.0/)). AGPL-3.0 makes a modified version offered over a network offer its source to its users, and a game server is exactly that ([AGPL-3.0](https://choosealicense.com/licenses/agpl-3.0/)). MPL-2.0's copyleft is per file: only modified MPL files must stay under MPL ([MPL-2.0](https://choosealicense.com/licenses/mpl-2.0/)). Permissive only, plus unmodified MPL-2.0, chosen.

## Decision

1. **Own work** (code, docs, art, audio, levels, names): **All rights reserved**. No `LICENSE` file; `README.md` → Licensing says so. If the repository ever goes public, choose a license then, in a new ADR.
2. **Contributions from friends**: **no formal terms** (no DCO, no CLA). Revisit if the code is ever opened.
3. **Dependencies** (npm packages and anything else bundled or run): **permissive licenses only**. Allow list, as [SPDX identifiers](https://spdx.org/licenses/): `MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Apache-2.0`, `0BSD`, `MPL-2.0` (used unmodified; `pnpm patch` on an MPL file is not allowed, because the patched file would have to be published under MPL-2.0). Also allowed, as permissive equivalents the stack's transitive dependencies already use: `MIT-0`, `BlueOak-1.0.0`, `Python-2.0`, `Unlicense`, `CC0-1.0`, and `CC-BY-4.0` for data packages (for example `caniuse-lite`, pulled in by browserslist). An SPDX `OR` expression passes when any branch is allowed; an `AND` expression needs every part allowed. Forbidden: GPL, LGPL and AGPL in any version, and any package whose license is missing or unknown. A non-SPDX string (for example `"MPL 2.0"`) is mapped to its SPDX identifier in a small override list kept with the check. The rule covers every dependency, development tools included. A package outside the list needs a new ADR or an amendment to this one. The project's own workspace packages set `"private": true` and `"license": "UNLICENSED"` (npm's marker for all rights reserved) and are skipped by the check. Fonts: `OFL-1.1` ([SIL Open Font License](https://openfontlicense.org/open-font-license-official-text/): fonts may be bundled with software but not sold by themselves, and every copy keeps the copyright notice and the license); each font is listed in the nearest `CREDITS.md` and its `OFL.txt` is kept and shipped next to the font files.
4. **Third-party assets** (art, audio, fonts aside), if ever needed: only `CC0-1.0` ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)) or `CC-BY-4.0` ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Each file is recorded in a `CREDITS.md` next to the assets (the folder layout is #62's, for example `games/<id>/client/assets/CREDITS.md`): file, source URL, author, license. CC BY 4.0 requires the attribution to go with the material shared, here the game players download, so CC BY credits are also shown to players (a credits screen or page generated from the `CREDITS.md` files, built with the first such asset, #79). CC0 needs no attribution, but it is recorded anyway.

## Consequences

- Easier: nothing to sign, nothing to publish; every allowed license permits commercial use and modification, so a later monetization or public repository does not force a dependency swap.
- Harder: a useful GPL or AGPL package is off limits; an unlicensed asset found online cannot be used. With no DCO or CLA, each friend keeps the copyright in what they contribute, so licensing the repository later needs every contributor's consent (or rewriting their parts).
- Follow-up for #28: a CI check fails the build on a dependency license outside the allow list, using a free tool ($0), for example `pnpm licenses list --json` (a pnpm subcommand, [docs](https://pnpm.io/cli/licenses)) checked against the allow list by a short script; the client build also emits a third-party licenses file (from the same command) so the MIT, BSD, ISC and Apache-2.0 notices travel with the bundle that minification strips them from.
- Follow-up for #79: if any CC BY asset is used, the players see its credit (Decision 4).
- Follow-up for #86: word lists are the project's own work under item 1; the denylist's source license follows items 3 and 4.
- Revisit if: the repository goes public, someone other than the owner contributes regularly, the project is monetized, or a needed package has a license outside the list.

## Owner's verdict

2026-12-07, in chat: "ок" to this exact proposal, relayed to the agent working #35: own code, docs and assets all rights reserved with no `LICENSE` file; no DCO or CLA for friends (departing from the agent's earlier DCO suggestion in #35 Notes); permissive dependencies only with the allow list above and `OFL-1.1` for fonts, GPL, AGPL, LGPL and unknown licenses forbidden, the CI check added by #28; third-party assets only CC0 or CC BY with a `CREDITS.md`; no comparative research report. The permissive equivalents in Decision 3, the `OR`/`AND` rule, the override list, the workspace-package exemption, the player-visible CC BY credits and the third-party licenses file were added after review on 2026-12-07: decided by agent, owner to confirm.

Sources (accessed 2026-12-07): [choosealicense.com: No license](https://choosealicense.com/no-permission/), [SPDX License List](https://spdx.org/licenses/), [choosealicense.com: MPL-2.0](https://choosealicense.com/licenses/mpl-2.0/), [AGPL-3.0](https://choosealicense.com/licenses/agpl-3.0/), [GPL-3.0](https://choosealicense.com/licenses/gpl-3.0/), [LGPL-3.0](https://choosealicense.com/licenses/lgpl-3.0/), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [SIL OFL 1.1 text](https://openfontlicense.org/open-font-license-official-text/), [pnpm licenses](https://pnpm.io/cli/licenses), [caniuse-lite on npm](https://www.npmjs.com/package/caniuse-lite).
