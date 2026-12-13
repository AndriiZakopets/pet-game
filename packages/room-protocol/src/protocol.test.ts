import { fc, test } from "@fast-check/vitest";
import { createRoom, isRoomCode, reduceRoom } from "@pet-game/room-core";
import { GAME_CHANNEL_VERSION, MIN_GAME_CHANNEL_VERSION } from "@pet-game/sync-realtime";
import { describe, expect, it } from "vitest";
import {
  IDENTITY_TOKEN_PATTERN,
  MIN_PROTOCOL_VERSION,
  PLAYER_ID_PATTERN,
  PROTOCOL_VERSION,
  negotiateProtocol,
  toRoomView,
} from "./index.ts";

describe("negotiateProtocol", () => {
  it("accepts the current version and N-1", () => {
    expect(negotiateProtocol({ min: PROTOCOL_VERSION, max: PROTOCOL_VERSION })).toBe(PROTOCOL_VERSION);
    expect(negotiateProtocol({ min: MIN_PROTOCOL_VERSION, max: MIN_PROTOCOL_VERSION })).toBe(MIN_PROTOCOL_VERSION);
  });

  it("is the game channel's version range: a connection's protocol is also its game channel version", () => {
    expect([MIN_PROTOCOL_VERSION, PROTOCOL_VERSION]).toEqual([MIN_GAME_CHANNEL_VERSION, GAME_CHANNEL_VERSION]);
  });

  it.each([
    [{ min: 1, max: 3 }, { min: 2, max: 4 }, 3],
    [{ min: 3, max: 5 }, { min: 1, max: 4 }, 4],
    [{ min: 1, max: 1 }, { min: 2, max: 3 }, null],
    [{ min: 5, max: 6 }, { min: 2, max: 3 }, null],
    [{ min: 3, max: 2 }, { min: 1, max: 9 }, null],
  ])("client %j, server %j → %j", (client, server, expected) => {
    expect(negotiateProtocol(client, server)).toBe(expected);
  });

  test.prop([
    fc.integer({ min: 0, max: 9 }),
    fc.integer({ min: 0, max: 9 }),
    fc.integer({ min: 0, max: 9 }),
    fc.integer({ min: 0, max: 9 }),
  ])("picks a version inside both ranges, or none when they do not overlap", (a, b, c, d) => {
    const client = { min: Math.min(a, b), max: Math.max(a, b) };
    const server = { min: Math.min(c, d), max: Math.max(c, d) };
    const version = negotiateProtocol(client, server);
    const overlap = client.min <= server.max && server.min <= client.max;
    if (!overlap) expect(version).toBeNull();
    else {
      expect(version).not.toBeNull();
      expect(version).toBe(Math.min(client.max, server.max));
    }
  });
});

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** base64url without padding, written out because core packages have no DOM or Node types. */
function base64url(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 6) {
      bits -= 6;
      out += B64.charAt((value >> bits) & 63);
    }
  }
  return bits > 0 ? out + B64.charAt((value << (6 - bits)) & 63) : out;
}

describe("identity formats", () => {
  it("matches a v4 UUID playerId and a 128-bit base64url token", () => {
    expect(PLAYER_ID_PATTERN.test("3b241101-e2bb-4255-8caf-4136c566a962")).toBe(true);
    expect(PLAYER_ID_PATTERN.test("3B241101-E2BB-4255-8CAF-4136C566A962")).toBe(false);
    expect(IDENTITY_TOKEN_PATTERN.test("AAAAAAAAAAAAAAAAAAAAAA")).toBe(true);
    expect(IDENTITY_TOKEN_PATTERN.test("AAAAAAAAAAAAAAAAAAAAAB")).toBe(false); // not 128 bits exactly
    expect(IDENTITY_TOKEN_PATTERN.test("AAAAAAAAAAAAAAAAAAAAA")).toBe(false);
  });

  test.prop([fc.uint8Array({ minLength: 16, maxLength: 16 })])("accepts every 16-byte token", (bytes) => {
    const token = base64url(bytes);
    expect(IDENTITY_TOKEN_PATTERN.test(token)).toBe(true);
  });
});

describe("toRoomView", () => {
  it("shows members without their token hashes", () => {
    const code = "K7MQ4X";
    if (!isRoomCode(code)) throw new Error("bad code");
    const room = createRoom({ code, gameId: "probe-event", limits: { maxPlayers: 2, seatHoldMs: 60_000 }, now: 0 });
    const joined = reduceRoom(room, { type: "join", playerId: "a", nickname: "Оля", tokenHash: "secret-hash", now: 1 });
    if (!joined.ok) throw new Error(joined.reason);
    const view = toRoomView(joined.room);
    expect(view).toEqual({
      code,
      gameId: "probe-event",
      status: "lobby",
      hostId: "a",
      maxPlayers: 2,
      members: [{ playerId: "a", nickname: "Оля", seat: 0, connected: true }],
    });
    expect(JSON.stringify(view)).not.toContain("secret-hash");
  });
});
