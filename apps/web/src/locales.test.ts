import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { DEFAULT_LOCALE, LOCALES, endonym, isLocale, localizedPath, pickLocale } from "./locales.ts";

describe("pickLocale", () => {
  it.each([
    ["en", ["uk-UA"], "en"],
    ["uk", ["en-US"], "uk"],
    [null, ["en-US", "uk"], "en"],
    [null, ["uk-UA", "en"], "uk"],
    [null, ["de-DE", "EN-gb"], "en"],
    [null, ["de-DE", "fr"], "uk"],
    [null, [], "uk"],
    ["fr", ["en"], "en"],
    ["", [], "uk"],
  ] as const)("stored %j, browser %j → %s", (stored, browser, expected) => {
    expect(pickLocale(stored, browser)).toBe(expected);
  });

  test.prop([fc.option(fc.string(), { nil: null }), fc.array(fc.string())])(
    "always returns a shipped locale",
    (stored, browser) => {
      expect(isLocale(pickLocale(stored, browser))).toBe(true);
    },
  );
});

describe("localizedPath", () => {
  it.each([
    ["/uk/", "en", "/en/"],
    ["/uk", "en", "/en/"],
    ["/en/join/ABCD", "uk", "/uk/join/ABCD"],
    ["/", "en", "/en/"],
    ["/fr/games/x", "uk", "/uk/fr/games/x"],
    ["/games/x", "en", "/en/games/x"],
    ["/en/", "en", "/en/"],
    ["/UK/", "uk", "/uk/UK/"], // locales are lower case: /UK/ is a page under /uk/ (not found)
  ] as const)("%s in %s → %s", (path, locale, expected) => {
    expect(localizedPath(path, locale)).toBe(expected);
  });

  test.prop([fc.array(fc.stringMatching(/^[a-z0-9-]{1,8}$/), { maxLength: 4 }), fc.constantFrom(...LOCALES)])(
    "puts the locale first and keeps the rest of a localized path",
    (rest, locale) => {
      const path = `/${DEFAULT_LOCALE}/${rest.join("/")}`;
      expect(localizedPath(path, locale)).toBe(`/${locale}/${rest.join("/")}`);
    },
  );
});

describe("endonym", () => {
  it("names each language in itself", () => {
    expect(endonym("uk")).toBe("Українська");
    expect(endonym("en")).toBe("English");
  });
});
