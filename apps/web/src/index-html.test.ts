import { describe, expect, it } from "vitest";
import html from "../index.html?raw";
import { MESSAGES } from "./messages.ts";

// index.html carries a Ukrainian title and `lang` before the shell starts; they must match the
// source catalog so no string lives outside the message catalogs.
describe("index.html", () => {
  it("starts in the primary locale with the home page title from uk.json", () => {
    expect(html).toContain('<html lang="uk">');
    expect(/<title>(.*)<\/title>/.exec(html)?.[1]).toBe(MESSAGES.uk["platform.home.title"]);
  });
});
