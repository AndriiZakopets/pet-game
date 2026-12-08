import { fc, test } from "@fast-check/vitest";
import { IDENTITY_TOKEN_PATTERN } from "@pet-game/room-protocol";
import { describe, expect, it } from "vitest";
import { IDENTITY_TTL_MS, currentIdentity, encodeToken } from "./identity.ts";

const FRESH = { playerId: "3b241101-e2bb-4255-8caf-4136c566a962", identityToken: "AAAAAAAAAAAAAAAAAAAAAA" };
const fresh = () => FRESH;
const STORED = {
  playerId: "9f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f",
  identityToken: "abcdefghijklmnopqrstuQ",
  nickname: "Оля",
  lastUsedAt: 1_000,
};

describe("currentIdentity", () => {
  it("creates an identity without a nickname on first use", () => {
    expect(currentIdentity(null, 5, fresh)).toEqual({ ...FRESH, nickname: null, lastUsedAt: 5 });
  });

  it("keeps the stored identity and refreshes its last use", () => {
    expect(currentIdentity(STORED, 2_000, fresh)).toEqual({ ...STORED, lastUsedAt: 2_000 });
  });

  it("replaces the whole identity, nickname included, after 30 days without use", () => {
    expect(currentIdentity(STORED, 1_000 + IDENTITY_TTL_MS - 1, fresh).playerId).toBe(STORED.playerId);
    expect(currentIdentity(STORED, 1_000 + IDENTITY_TTL_MS, fresh)).toEqual({
      ...FRESH,
      nickname: null,
      lastUsedAt: 1_000 + IDENTITY_TTL_MS,
    });
  });

  it.each([
    "x",
    { ...STORED, playerId: 1 },
    { ...STORED, nickname: 3 },
    { ...STORED, lastUsedAt: "1" },
    { ...STORED, lastUsedAt: Number.NaN },
    { ...STORED, lastUsedAt: 9_999 }, // last used in the future: the clock or the data is wrong
    { playerId: STORED.playerId, identityToken: STORED.identityToken, lastUsedAt: 1 },
    { ...STORED, playerId: "not-a-uuid" },
    { ...STORED, playerId: STORED.playerId.toUpperCase() },
    { ...STORED, identityToken: "short" },
    { ...STORED, identityToken: "abcdefghijklmnopqrstuB" }, // not 128 bits: the last character carries spare bits
  ])("replaces unusable stored data %j", (stored) => {
    expect(currentIdentity(stored, 5_000, fresh).playerId).toBe(FRESH.playerId);
  });
});

describe("stored nickname", () => {
  it.each(["", "  Оля  ", "a".repeat(25), "О\u202Eля"])("drops %j but keeps the ids", (nickname) => {
    const current = currentIdentity({ ...STORED, nickname }, 2_000, fresh);
    expect(current).toEqual({ ...STORED, nickname: null, lastUsedAt: 2_000 });
  });

  it("keeps a missing nickname missing", () => {
    expect(currentIdentity({ ...STORED, nickname: null }, 2_000, fresh).nickname).toBeNull();
  });
});

describe("encodeToken", () => {
  test.prop([fc.uint8Array({ minLength: 16, maxLength: 16 })])(
    "gives the 22-character wire form the server accepts",
    (bytes) => {
      expect(encodeToken(bytes)).toMatch(IDENTITY_TOKEN_PATTERN);
    },
  );
});
