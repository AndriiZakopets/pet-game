// The wire codec fixtures of every committed version (fixtures/codec/v<k>/, written by
// fixtures/codec/record.ts) against this build: the N-1 half of live-compatibility.md rule 2 for
// the game's own codecs, until #57 wires them into the release suite.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type HurtomState, hashState } from "../sim.ts";
import { decodeInputs, encodeInputs } from "./input.ts";
import { SNAPSHOT_CODEC_VERSION, decodeSnapshot, encodeDelta, encodeKeyframe, migrateSnapshot } from "./snapshot.ts";

const root = new URL("../../fixtures/codec/", import.meta.url);
const versions = readdirSync(root, { withFileTypes: true })
  .filter((e) => e.isDirectory() && /^v\d+$/.test(e.name))
  .map((e) => Number(e.name.slice(1)))
  .toSorted((a, b) => a - b);
const read = (version: number, name: string): Record<string, unknown> => {
  const data: Record<string, unknown> = JSON.parse(readFileSync(new URL(`v${version}/${name}`, root), "utf8"));
  return data;
};
const bytes = (value: unknown) => new Uint8Array(Buffer.from(String(value), "base64"));

/** A keyframe fixture of `version`, migrated to this version and decoded. */
function keyframe(version: number, encoded: unknown): HurtomState {
  const result = decodeSnapshot(migrateSnapshot(version, bytes(encoded)) ?? new Uint8Array());
  if (!result.ok) throw new Error(`keyframe v${version}: ${result.error}`);
  return result.value;
}

describe("wire codec fixtures", () => {
  it("has the current version's", () => {
    expect(versions).toContain(SNAPSHOT_CODEC_VERSION);
  });

  describe.each(versions)("v%i", (version) => {
    const current = version === SNAPSHOT_CODEC_VERSION;

    it("decodes the keyframe, migrated to this version", () => {
      const fixture = read(version, "keyframe.json");
      expect(keyframe(version, fixture["bytes"]).seats.length).toBeGreaterThan(0);
    });

    it("decodes the delta against its base", () => {
      const fixture = read(version, "delta.json");
      expect(decodeSnapshot(bytes(fixture["bytes"]), keyframe(version, fixture["base"])).ok).toBe(true);
    });

    it.runIf(current)("decodes the current version's snapshots to the recorded hash and the same bytes", () => {
      const kf = read(version, "keyframe.json");
      const kfState = keyframe(version, kf["bytes"]);
      expect(hashState(kfState)).toBe(kf["hash"]);
      expect(encodeKeyframe(kfState)).toEqual(bytes(kf["bytes"]));
      const delta = read(version, "delta.json");
      const base = keyframe(version, delta["base"]);
      const result = decodeSnapshot(bytes(delta["bytes"]), base);
      const state = result.ok ? result.value : base;
      expect(result.ok).toBe(true);
      expect(hashState(state)).toBe(delta["hash"]);
      expect(encodeDelta(base, state)).toEqual(bytes(delta["bytes"]));
    });

    it("decodes the input frame", () => {
      const fixture = read(version, "inputs.json");
      const result = decodeInputs(bytes(fixture["bytes"]));
      expect(result).toEqual({ ok: true, value: fixture["frame"] });
      expect(result.ok ? encodeInputs(result.value) : null).toEqual(bytes(fixture["bytes"]));
    });
  });
});
