# Security and privacy

Reference baseline: OWASP ASVS level 1 and the OWASP Top 10, applied proportionally to a small anonymous game site.

## Server authority

1. Clients send **inputs** (pressed actions with sequence numbers), never state. The server simulates and broadcasts state.
2. Every inbound message is schema-validated, size-limited and rate-limited at the boundary. Invalid input is dropped and logged, never crashes a room.
3. Room membership and host privileges are checked on the server for every action.

## Anonymous access and abuse

1. Room codes are random, short-lived and not guessable by enumeration (enough entropy plus join rate limits per IP/session).
2. Rate limits on room creation, joins and messages.
3. Nicknames: length limit, Unicode normalization, profanity filter, rendered as text (never as HTML).
4. Rooms close when empty or idle; resource caps per room and per instance protect the budget.
5. Tokens are random, sent over TLS only, never put in URLs or logs, and expire. The anonymous browser identity token (ADR-0017) lives in `localStorage`, is replaced after 30 days without use, carries no nickname (that is a separate field, so renaming keeps the identity), and rooms store only its hash.

## Secrets and supply chain

1. No secrets in the repository, logs, client bundles or error messages. Secrets come from Secret Manager or CI secrets by name.
2. CI authenticates to the cloud without long-lived keys (workload identity federation).
3. Least-privilege service accounts per environment; agents get no production write access.
4. Dependencies are pinned via lockfile, scanned and updated automatically.

## Personal data (GDPR applies: EU players)

1. Collect the minimum: a nickname and an anonymous browser identity (`playerId` plus a secret `identityToken`, ADR-0017). No email, no real names unless accounts are added later.
2. No third-party tracking or analytics cookies without consent. Prefer cookieless, privacy-friendly metrics.
3. Room records (ADR-0017) keep nicknames only while the room lives and are deleted 24 hours after it closes.
4. Logs carry `playerId`, never the `identityToken`, never IP addresses beyond what abuse protection needs, with short retention.
5. A short privacy page in both locales.

## Verification

- Fuzz/property tests feed malformed and hostile messages to the server.
- Dependency and secret scanning run in CI.
