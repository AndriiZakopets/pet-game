# ADR-0002: Repository language

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

The owner is Ukrainian-speaking. The product's primary locale is Ukrainian. Most repository text (AGENTS.md, tasks, ADRs, code) is read by AI agents in every session, and token cost matters under a $30/month total budget. Cyrillic text typically costs roughly 2–3× more tokens than the equivalent English, and English matches the vocabulary of tools, libraries and documentation that agents search.

## Options considered

1. **Everything in English** (code, docs, tasks, commits); Ukrainian only in locale files and in conversation. Cheapest in tokens, consistent with tooling. The owner reads docs in a second language.
2. **Docs and tasks in Ukrainian, code in English.** Comfortable for the owner, more expensive for every agent session, mixed vocabulary.
3. **Split:** agent-facing files in English, owner-facing reports (research, VISION) in Ukrainian.

## Decision

Option 1. Conversations with the owner stay in Ukrainian; agents summarize research and decisions to the owner in Ukrainian in chat.

## Consequences

- Lower token cost on every session; one vocabulary across code and docs.
- Revisit if reading English docs becomes a burden for the owner — option 3 is the fallback.
