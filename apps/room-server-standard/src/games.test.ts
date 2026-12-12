import { describe, expect, it } from "vitest";
import { MANIFESTS } from "./games.ts";

describe("the standard pool's registry", () => {
  it("lists each game once, realtime-pool games included (their lobbies run here)", () => {
    const ids = MANIFESTS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(MANIFESTS.map((m) => m.hosting.pool)).toContain("realtime");
  });
});
