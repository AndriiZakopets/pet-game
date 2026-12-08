import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { NICKNAME_MAX_LENGTH, normalizeNickname } from "./index.ts";

describe("normalizeNickname", () => {
  it.each([
    ["Andrii", "Andrii"],
    ["  Оля  ", "Оля"],
    ["a \t\n b", "a b"],
    ["Ма\u0301ксим", "Ма\u0301ксим".normalize("NFC")],
    ["evil\u202Eroot", "evilroot"],
    ["zero\u200Bwidth", "zerowidth"],
    ["bell\u0007", "bell"],
    ["👩\u200D💻 dev", "👩\u200D💻 dev"],
    ["x".repeat(NICKNAME_MAX_LENGTH), "x".repeat(NICKNAME_MAX_LENGTH)],
    ["😀".repeat(NICKNAME_MAX_LENGTH), "😀".repeat(NICKNAME_MAX_LENGTH)],
  ])("%j → %j", (input, expected) => {
    expect(normalizeNickname(input)).toBe(expected);
  });

  it.each(["", "   ", "\u202E\u200B", "x".repeat(NICKNAME_MAX_LENGTH + 1)])("rejects %j", (input) => {
    expect(normalizeNickname(input)).toBeNull();
  });

  test.prop([fc.string({ unit: "binary" })])("is idempotent and keeps the limits", (input) => {
    const name = normalizeNickname(input);
    if (name === null) return;
    expect(normalizeNickname(name)).toBe(name);
    expect(Array.from(name).length).toBeGreaterThan(0);
    expect(Array.from(name).length).toBeLessThanOrEqual(NICKNAME_MAX_LENGTH);
    expect(name).toBe(name.trim());
    expect(name).not.toMatch(/[\p{Cc}\u202A-\u202E\u2066-\u2069]|\s{2}/u);
  });
});
