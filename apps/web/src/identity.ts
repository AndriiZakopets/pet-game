// The anonymous browser identity (ADR-0017 → Identity): a public `playerId`, a secret 128-bit
// `identityToken` and the nickname, kept in `localStorage` and replaced after 30 days without use.
// The rules are pure functions; `identity-store.ts` does the storage.

import { normalizeNickname } from "@pet-game/room-core";
import { IDENTITY_TOKEN_PATTERN, PLAYER_ID_PATTERN } from "@pet-game/room-protocol";

export const IDENTITY_TTL_MS = 30 * 86_400_000;

export interface BrowserIdentity {
  readonly playerId: string;
  readonly identityToken: string;
  readonly nickname: string | null;
  /** Milliseconds since the epoch; the 30 days count from here. */
  readonly lastUsedAt: number;
}

export interface FreshIds {
  readonly playerId: string;
  readonly identityToken: string;
}

function isIdentity(value: unknown): value is BrowserIdentity {
  if (typeof value !== "object" || value === null) return false;
  if (!("playerId" in value) || !("identityToken" in value) || !("nickname" in value) || !("lastUsedAt" in value))
    return false;
  const { playerId, identityToken, nickname, lastUsedAt } = value;
  return (
    typeof playerId === "string" &&
    PLAYER_ID_PATTERN.test(playerId) &&
    typeof identityToken === "string" &&
    IDENTITY_TOKEN_PATTERN.test(identityToken) &&
    (nickname === null || typeof nickname === "string") &&
    typeof lastUsedAt === "number" &&
    Number.isFinite(lastUsedAt)
  );
}

/**
 * The identity to use now: the stored one with `lastUsedAt` moved to `now`, or a fresh one (no
 * nickname) when nothing usable is stored or it was last used 30 days ago or more. A stored
 * nickname that is not a valid, normalized nickname is dropped (asked again); the ids are kept.
 */
export function currentIdentity(stored: unknown, now: number, fresh: () => FreshIds): BrowserIdentity {
  if (isIdentity(stored) && now - stored.lastUsedAt < IDENTITY_TTL_MS && stored.lastUsedAt <= now) {
    const nickname =
      stored.nickname !== null && normalizeNickname(stored.nickname) === stored.nickname ? stored.nickname : null;
    return { ...stored, nickname, lastUsedAt: now };
  }
  return { ...fresh(), nickname: null, lastUsedAt: now };
}

/** 16 random bytes as base64url without padding: the identity token's wire form. */
export function encodeToken(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
