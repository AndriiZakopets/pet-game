# ADR-0001: Record decisions as ADRs

- **Status:** Accepted
- **Date:** 2026-12-05

## Context

The project is developed mostly by AI agents across many short, separate chats. Decisions made in one chat must reach every later chat without re-discussion, and the owner wants to see the reasoning behind each tool choice.

## Decision

Every decision that is costly to reverse is recorded as an ADR in `docs/adr/`, backed by a research report in `docs/research/` when options were compared. Agents draft ADRs as `Proposed`; the owner accepts or rejects them.

## Consequences

- New chats load decisions from files instead of conversation history, which keeps prompts small.
- Slight overhead per decision; small reversible choices skip the ADR.
