import { describe, expect, it } from "vitest";
import { MESSAGES } from "./messages.ts";
import { LOCALES } from "./locales.ts";

describe("message catalogs", () => {
  const ukIds = Object.keys(MESSAGES.uk).toSorted();

  it.each(LOCALES)("%s has exactly the IDs of the uk source catalog", (locale) => {
    expect(Object.keys(MESSAGES[locale]).toSorted()).toEqual(ukIds);
  });

  it.each(LOCALES)("%s has no empty message", (locale) => {
    expect(Object.entries(MESSAGES[locale]).filter(([, text]) => text.trim() === "")).toEqual([]);
  });

  it("uses the platform namespace for every ID", () => {
    expect(ukIds.filter((id) => !/^platform\.[a-z][A-Za-z]*\.[a-z][A-Za-z]*$/.test(id))).toEqual([]);
  });
});
