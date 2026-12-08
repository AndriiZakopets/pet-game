import { fc, test } from "@fast-check/vitest";
import { IDENTITY_TOKEN_PATTERN } from "@pet-game/room-protocol";
import { describe, expect, it } from "vitest";
import { IDENTITY_TTL_MS, currentIdentity, encodeToken } from "./identity.ts";

const FRESH = { playerId: "3b241101-e2bb-4255-8caf-4136c566a962", identityToken: "AAAAAAAAAAAAAAAAAAAAAA" };
const fresh = () => FRESH;
const STORED = { playerId: "p", identityToken: "t", nickname: "Оля", lastUsedAt: 1_000 };

describe("currentIdentity", () => {
  it("creates an identity without a nickname on first use", () => {
    expect(currentIdentity(null, 5, fresh)).toEqual({ ...FRESH, nickname: null, lastUsedAt: 5 });
  });

  it("keeps the stored identity and refreshes its last use", () => {
    expect(currentIdentity(STORED, 2_000, fresh)).toEqual({ ...STORED, lastUsedAt: 2_000 });
  });

  it("replaces the whole identity, nickname included, after 30 days without use", () => {
    expect(currentIdentity(STORED, 1_000 + IDENTITY_TTL_MS - 1, fresh).playerId).toBe("p");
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
    { playerId: "p", identityToken: "t", lastUsedAt: 1 },
  ])("replaces unusable stored data %j", (stored) => {
    expect(currentIdentity(stored, 5_000, fresh).playerId).toBe(FRESH.playerId);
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
