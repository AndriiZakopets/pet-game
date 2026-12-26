import { describeManifestConformance } from "@pet-game/game-contract/testing";
import { describe, expect, it } from "vitest";
import { hurtom } from "./index.ts";

describe("hurtom manifest", () => {
  it("is the realtime game for two to eight players, hidden until its release, with a one-minute seat hold", () => {
    expect(hurtom.id).toBe("hurtom");
    expect(hurtom.hosting.pool).toBe("realtime");
    expect(hurtom.players).toEqual({ min: 2, max: 8, seatHoldMs: 60_000 });
    expect(hurtom.catalog.hidden).toBe(true);
  });

  it("titles the game Гуртом in Ukrainian and Hurtom in English (#61)", async () => {
    expect((await hurtom.i18n.catalogs.uk())[hurtom.catalog.titleKey]).toBe("Гуртом");
    expect((await hurtom.i18n.catalogs.en())[hurtom.catalog.titleKey]).toBe("Hurtom");
  });
});

// The definition's tests run the full conformance kit (`@pet-game/hurtom-definition`).
describeManifestConformance(hurtom);
