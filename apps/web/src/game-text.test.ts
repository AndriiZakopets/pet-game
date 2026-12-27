import { describe, expect, it, vi } from "vitest";
import type { GameManifest } from "@pet-game/game-contract";
import { hurtom } from "@pet-game/hurtom-manifest";
import { loadGameText } from "./game-text.ts";

describe("a game's strings on the platform's pages", () => {
  it("loads the title and the description in each locale, and fetches each catalog once", async () => {
    const uk = await loadGameText(hurtom, "uk");
    expect(uk(hurtom.catalog.titleKey)).toBe("Гуртом");
    expect(uk(hurtom.catalog.descriptionKey)).toMatch(/^Кооперативний платформер/);
    const en = await loadGameText(hurtom, "en");
    expect(en(hurtom.catalog.titleKey)).toBe("Hurtom");
    expect(await loadGameText(hurtom, "uk")).toBe(uk);
  });

  it("shows every how-to-play and controls line the manifest names, in both locales", async () => {
    for (const locale of ["uk", "en"] as const) {
      const format = await loadGameText(hurtom, locale);
      const keys = [...(hurtom.catalog.howToPlayKeys ?? []), ...(hurtom.catalog.controlsKeys ?? [])];
      expect(keys.length).toBeGreaterThan(0);
      for (const id of keys) expect(format(id).trim()).not.toBe("");
    }
  });

  it("tries again after a failed fetch", async () => {
    const catalog = vi
      .fn<() => Promise<Record<string, string>>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ "retry.catalog.title": "Ще раз" });
    const game: GameManifest = {
      ...hurtom,
      id: "retry",
      i18n: { namespace: "retry", catalogs: { uk: catalog, en: catalog } },
    };
    await expect(loadGameText(game, "uk")).rejects.toThrow("offline");
    const format = await loadGameText(game, "uk");
    expect(format("retry.catalog.title")).toBe("Ще раз");
    expect(catalog).toHaveBeenCalledTimes(2);
  });
});
