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
4. **Dependencies: permissive only vs. also copyleft**: GPL and LGPL require disclosing source under the same license when the work is distributed, and the client bundle is distributed to every browser ([GPL-3.0](https://choosealicense.com/licenses/gpl-3.0/), [LGPL-3.0](https://choosealicense.com/licenses/lgpl-3.0/)), and AGPL-3.0 extends them to users who interact with the software over a network, which is exactly what a game server is ([AGPL-3.0](https://choosealicense.com/licenses/agpl-3.0/)). MPL-2.0's copyleft is per file: only modified MPL files must stay under MPL ([MPL-2.0](https://choosealicense.com/licenses/mpl-2.0/)). Permissive only, plus unmodified MPL-2.0, chosen.

## Decision

1. **Own work** (code, docs, art, audio, levels, names): **All rights reserved**. No `LICENSE` file; `README.md` → Licensing says so. If the repository ever goes public, choose a license then, in a new ADR.
2. **Contributions from friends**: **no formal terms** (no DCO, no CLA). Revisit if the code is ever opened.
3. **Dependencies** (npm packages and anything else bundled or run): **permissive licenses only**. Allow list, as [SPDX identifiers](https://spdx.org/licenses/): `MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Apache-2.0`, `0BSD`, `MPL-2.0` (files used unmodified; a patched MPL file stays MPL). Forbidden: GPL, LGPL and AGPL in any version, and any package whose license is missing or unknown. A package outside the list needs a new ADR or an amendment to this one. Fonts: `OFL-1.1` ([SIL Open Font License](https://openfontlicense.org/open-font-license-official-text/): fonts may be bundled with software but not sold by themselves) in addition to the list.
4. **Third-party assets** (art, audio, fonts aside), if ever needed: only `CC0-1.0` ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)) or `CC-BY-4.0` ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Each file is recorded in a `CREDITS.md` next to the assets (for example `games/<id>/assets/CREDITS.md`): file, source URL, author, license. CC BY needs that attribution; CC0 does not, but it is recorded anyway.

## Consequences

- Easier: nothing to sign, nothing to publish; every allowed license permits commercial use and modification, so a later monetization or public repository does not force a dependency swap.
- Harder: a useful GPL or AGPL package is off limits; an unlicensed asset found online cannot be used.
- Follow-up for #28: a CI check fails the build on a dependency license outside the allow list, using a free tool ($0), for example `pnpm licenses list --json` (a pnpm subcommand, [docs](https://pnpm.io/cli/licenses)) checked against the allow list by a short script.
- Follow-up for #86: word lists are the project's own work under item 1; the denylist's source license follows items 3 and 4.
- Revisit if: the repository goes public, someone other than the owner contributes regularly, the project is monetized, or a needed package has a license outside the list.

Sources (accessed 2026-12-07): [choosealicense.com: No license](https://choosealicense.com/no-permission/), [SPDX License List](https://spdx.org/licenses/), [choosealicense.com: MPL-2.0](https://choosealicense.com/licenses/mpl-2.0/), [AGPL-3.0](https://choosealicense.com/licenses/agpl-3.0/), [GPL-3.0](https://choosealicense.com/licenses/gpl-3.0/), [LGPL-3.0](https://choosealicense.com/licenses/lgpl-3.0/), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [SIL OFL 1.1 text](https://openfontlicense.org/open-font-license-official-text/), [pnpm licenses](https://pnpm.io/cli/licenses).
