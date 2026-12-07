# ADR-0022: Agents use the owner's `gh` login; no GitHub MCP server

- **Status:** Accepted (2026-12-07, the owner's decision in chat, #33)
- **Date:** 2026-12-07
- **Research:** none; [ADR-0012](0012-mcp-automation.md) → Options considered, item 1, lists the identity options.
- **Changes:**
  - [ADR-0012](0012-mcp-automation.md) → agent GitHub identity: option A (the owner's existing `gh` login) replaces option B (a fine-grained PAT for this repository). Verdict items 1 and 2, the `agent` row's GitHub cell in Identities, and the owner follow-up "create the fine-grained PAT" no longer hold. The `github` server leaves `.mcp.json` and the MCP servers table, so the follow-up that denies its branch-writing tools (task-11, now #103) is moot. ADR-0012's status line says `Amended by ADR-0022: agents use the owner's gh login, no GitHub MCP server`.
  - [ADR-0009](0009-backlog-tooling.md) → Tools and the task-12 follow-up: the GitHub MCP `issues` toolset is gone; `gh` covers sub-issues, types and fields. ADR-0009's status line says `Amended by ADR-0022: no GitHub MCP toolset, agents use gh only`.

## Context

The owner's decision on #33 (owner action C) and the reason: [VISION → Proportionate security and process](../VISION.md), a pet project, keep it simple. Without `GITHUB_MCP_PAT` the `github` MCP server cannot connect, and every session showed it failing.

## Options considered

ADR-0012 item 1: A. the owner's `gh` login (chosen now: no token to create or rotate; broad, but the guards below stay); B. a fine-grained PAT for this repository (chosen in ADR-0012, never created); C. a machine user; D. a GitHub App. All $0.

## Decision

1. Agents work on GitHub through `gh` on the owner's login, and through `git` for branch writes (hooks still run). No agent token is created.
2. The `github` server is removed from `.mcp.json`: it could not connect without the token, and `gh` covers the same work. Re-adding it (with any token) needs a new amendment of ADR-0012.
3. Everything else in ADR-0012 stands.

## Consequences

- Easier: no token to create, rotate or store; no failing server in every session.
- Harder: the agent session can do whatever the owner's `gh` login can, across all of the owner's repositories, including pushing `.github/workflows/` changes (`workflow` scope). The guards stay the local hooks, the release gate (ADR-0008) and the owner-merged Release PR (ADR-0003, ADR-0021).
- Revisit when a collaborator or a cloud agent needs its own GitHub access, or an agent misuses the broad login.

## Owner's verdict

- **2026-12-07: accepted** (owner's decision in chat, as relayed to the agent): "Agents keep using the owner's existing `gh` login (GitHub CLI OAuth token). No fine-grained `GITHUB_MCP_PAT` will be created. The owner reviews and deletes unrecognised personal access tokens; nothing to track."
