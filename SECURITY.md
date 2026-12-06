# Security policy

## Report a problem privately

Never describe an unfixed vulnerability in an issue, a pull request, a commit message or a game room: issues and pull requests are visible to every collaborator, and the live site's rooms are shared. The fix's pull request describes the problem once the fix is ready to merge.

**Contact channel: not chosen yet.** The owner picks it in [#36](https://github.com/AndriiZakopets/pet-game/issues/36); until then, tell the repository owner ([@AndriiZakopets](https://github.com/AndriiZakopets)) directly through a private channel you already share with them, and say "security" in the first line. This page publishes no email address or phone number.

GitHub's private vulnerability reporting ("Report a vulnerability" on the Security tab) is [documented for public repositories](https://docs.github.com/en/code-security/security-advisories/working-with-repository-security-advisories/configuring-private-vulnerability-reporting-for-a-repository) only. This repository is private, and the reporting API answers `404` for it (checked 2026-12-07), so it is not available here. Revisit if the repository becomes public.

Include what you can:

- what is affected (a file or commit, or a URL on the site) and what an attacker could do;
- steps to reproduce, with the date and the environment (local, preview, staging or production);
- whether you think it is being exploited now.

Do not test against other players, read their data, or degrade the live site to prove a point; a description is enough.

## In scope

- **The live site**, once it runs, in production and staging: the web app on `game.snailz3.com` and `staging.game.snailz3.com`, the room servers' `run.app` APIs and the realtime hosts `rt.prod.` and `rt.nonprod.game.snailz3.com`; pull-request previews too, since they share the nonprod project (hostnames: [ADR-0011](docs/adr/0011-environments-testing.md) → Hostnames, [ADR-0007](docs/adr/0007-runtime-and-deploys.md)): breaking server authority, such as changing game state from a client, joining a room without its code, or acting as a room's host without being it; leaking or reusing another player's `identityToken`; nicknames rendered as HTML; personal data kept longer, or in more places, than [security-privacy.md](docs/standards/security-privacy.md) allows; bypassing the rate limits or cost guards in a way that costs money or takes the site down.
- **This repository:** a committed secret or token; a workflow, hook or script that could leak secrets or deploy to production outside the CI/CD pipeline; a vulnerable or malicious dependency.

The rules a report is measured against are in [docs/standards/security-privacy.md](docs/standards/security-privacy.md).

## Out of scope

- Denial-of-service floods or load tests against the live site.
- Social engineering of the owner or players, and attacks that need physical access to a player's device.
- Problems in Google Cloud, Cloudflare, Firebase or GitHub themselves; report those to the vendor.
- Missing hardening with no demonstrated impact (headers, TLS settings) unless it breaks a rule in the security standard.

## What to expect

This is a hobby project run by one person, so these are goals, not guarantees:

- an acknowledgement within 7 days;
- a first assessment (accepted or not, and how serious) within 14 days;
- a fix for an accepted problem as soon as practical, shipped through the normal release ([docs/runbooks/release-and-rollback.md](docs/runbooks/release-and-rollback.md)); a problem that exposes players' data or costs money comes first.

Only the latest release is supported: there is one live version of the site, and `main` is the only maintained branch ([ADR-0003](docs/adr/0003-git-workflow.md)). There is no bug bounty. With your permission, you are credited in the fix's pull request.

If you find a leaked secret (a token, key or password in the repository, a log or a page), tell the owner the same way and do not use or share it.
