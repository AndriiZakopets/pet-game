// Fuzz tests of the control channel's boundary (security-privacy.md → Server authority 2):
// malformed, oversized and hostile input is refused without throwing.
import { fc, test } from "@fast-check/vitest";
import { MAX_MESSAGE_BYTES } from "@pet-game/room-protocol";
import { describe, expect, it } from "vitest";
import { createRoomRequestSchema, parseClientMessage } from "./protocol-schema.ts";

const PLAYER = "3b241101-e2bb-4255-8caf-4136c566a962";
const TOKEN = "AAAAAAAAAAAAAAAAAAAAAA";

describe("parseClientMessage", () => {
  it.each([
    { type: "hello", protocol: { min: 1, max: 1 }, build: "local" },
    { type: "join", code: "k7m-q4x", playerId: PLAYER, identityToken: TOKEN, nickname: "Оля" },
    { type: "leave" },
    { type: "kick", playerId: PLAYER },
    { type: "transferHost", playerId: PLAYER },
    { type: "restart" },
  ])("accepts %j", (message) => {
    expect(parseClientMessage(JSON.stringify(message))).toEqual({ ok: true, message });
  });

  it.each([
    ["{", "not-json"],
    ["", "not-json"],
    ["null", "schema"],
    ["[]", "schema"],
    [JSON.stringify({ type: "leave", extra: 1 }), "schema"],
    [JSON.stringify({ type: "restart", level: "demo" }), "schema"],
    [JSON.stringify({ type: "join", code: "K7MQ4X", playerId: "x", identityToken: TOKEN, nickname: "a" }), "schema"],
    [
      JSON.stringify({ type: "join", code: "K7MQ4X", playerId: PLAYER, identityToken: "short", nickname: "a" }),
      "schema",
    ],
    [JSON.stringify({ type: "hello", protocol: { min: 1.5, max: 2 }, build: "x" }), "schema"],
    [JSON.stringify({ type: "__proto__" }), "schema"],
    [JSON.stringify({ type: "leave", padding: "x".repeat(MAX_MESSAGE_BYTES) }), "too-large"],
    ["€".repeat(Math.ceil(MAX_MESSAGE_BYTES / 3) + 1), "too-large"],
  ])("refuses %j as %s", (text, reason) => {
    expect(parseClientMessage(text)).toEqual({ ok: false, reason });
  });

  test.prop([fc.string({ unit: "binary", maxLength: 6_000 })])("never throws on any text", (text) => {
    expect(() => parseClientMessage(text)).not.toThrow();
  });

  test.prop([fc.jsonValue()])("never throws on any JSON and accepts only known message types", (value) => {
    const parsed = parseClientMessage(JSON.stringify(value));
    if (parsed.ok)
      expect(["hello", "join", "leave", "kick", "transferHost", "start", "cancelStart", "restart"]).toContain(
        parsed.message.type,
      );
  });

  test.prop([
    fc.record({
      type: fc.constant("join"),
      code: fc.string({ maxLength: 40 }),
      playerId: fc.oneof(fc.constant(PLAYER), fc.string()),
      identityToken: fc.oneof(fc.constant(TOKEN), fc.string()),
      nickname: fc.string({ maxLength: 200 }),
    }),
  ])("checks the shape of joins", (message) => {
    const parsed = parseClientMessage(JSON.stringify(message));
    const valid =
      message.code.length <= 16 &&
      message.playerId === PLAYER &&
      message.identityToken === TOKEN &&
      message.nickname.length <= 128;
    expect(parsed.ok).toBe(valid);
  });
});

describe("createRoomRequestSchema", () => {
  it("takes a game id and nothing else", () => {
    expect(createRoomRequestSchema.safeParse({ gameId: "probe-event" }).success).toBe(true);
    expect(createRoomRequestSchema.safeParse({ gameId: "probe-event", host: "x" }).success).toBe(false);
    expect(createRoomRequestSchema.safeParse({ gameId: "x".repeat(65) }).success).toBe(false);
  });
});
