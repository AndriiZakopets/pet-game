// The kit fails a game that breaks the contract: each fixture game here breaks one thing (#43).
import { describe, expect, it } from "vitest";
import {
  checkDefinition,
  checkManifest,
  describeGameConformance,
  describeManifestConformance,
  sameData,
} from "./index.ts";
import { type Counter, EN, UK, definitionFixtures, manifestWith } from "./fixture-game.ts";

const withHelp = (base: typeof UK, text: string) => ({ ...base, "fixture.help.goal": text, "fixture.help.keys": text });

const V2 = manifestWith({ versions: { simVersion: 1, gameProtocol: 1, snapshot: 2 } });

/** The problems the kit finds in the fixture game's definition after `change`. */
const definitionProblems = (change: Parameters<typeof definitionFixtures>[0] = {}) =>
  checkDefinition(V2, definitionFixtures(change));

describe("the conformance kit on a game that conforms", () => {
  it("finds no problem", async () => {
    expect(await checkManifest(V2)).toEqual([]);
    expect(await definitionProblems()).toEqual([]);
  });
});

// The kit's own tests pass on the conforming fixture game, as a game's tests would.
describeGameConformance({ manifest: V2, definition: definitionFixtures() });
describeManifestConformance(manifestWith());

describe("the conformance kit on the manifest", () => {
  it("fails a missing uk key", async () => {
    const { ["fixture.catalog.description"]: _, ...uk } = UK;
    expect(await checkManifest(manifestWith({}, { uk }))).toEqual([
      'uk catalog has no "fixture.catalog.description"',
      'uk catalog lacks "fixture.catalog.description", which en has',
    ]);
  });

  it("fails an en catalog that lacks a uk key, or a key outside the namespace, or an empty text", async () => {
    const { ["fixture.settings.rounds"]: _, ...en } = EN;
    expect(await checkManifest(manifestWith({}, { en: { ...en, "other.key": "x" } }))).toEqual([
      'en catalog has no "fixture.settings.rounds"',
      'en key "other.key" is outside the namespace "fixture."',
      'en catalog lacks "fixture.settings.rounds", which uk has',
      'uk catalog lacks "other.key", which en has',
    ]);
    expect(await checkManifest(manifestWith({}, { uk: { ...UK, "fixture.catalog.title": " " } }))).toEqual([
      'uk key "fixture.catalog.title" has no text',
    ]);
  });

  it("fails a how-to-play or controls key the catalogs lack", async () => {
    const catalog = {
      hidden: true,
      titleKey: "fixture.catalog.title",
      descriptionKey: "fixture.catalog.description",
      howToPlayKeys: ["fixture.help.goal"],
      controlsKeys: ["fixture.help.keys"],
    };
    expect(await checkManifest(manifestWith({ catalog }))).toEqual([
      'uk catalog has no "fixture.help.goal"',
      'uk catalog has no "fixture.help.keys"',
      'en catalog has no "fixture.help.goal"',
      'en catalog has no "fixture.help.keys"',
    ]);
    const catalogs = { uk: withHelp(UK, "Мета"), en: withHelp(EN, "Goal") };
    expect(await checkManifest(manifestWith({ catalog }, catalogs))).toEqual([]);
  });

  it("fails players.min above players.max, and counts that are not whole numbers", async () => {
    expect(await checkManifest(manifestWith({ players: { min: 5, max: 4 } }))).toEqual([
      "players.min 5 is more than players.max 4",
    ]);
    expect(await checkManifest(manifestWith({ players: { min: 0, max: 1.5, seatHoldMs: -1 } }))).toEqual([
      "players.min 0 is not a whole number of at least 1",
      "players.max 1.5 is not a whole number of at least 1",
      "players.seatHoldMs -1 is not a whole number of milliseconds",
    ]);
  });

  it("fails settings defaults that do not pass the schema", async () => {
    const manifest = manifestWith();
    const broken = manifestWith({ settings: { ...manifest.settings, defaults: { rounds: 0 } } });
    expect(await checkManifest(broken)).toEqual(["settings.defaults do not pass settings.schema"]);
  });

  it("fails a settings message key missing from the catalogs", async () => {
    const manifest = manifestWith();
    const broken = manifestWith({ settings: { ...manifest.settings, messageKeys: ["fixture.settings.speed"] } });
    expect(await checkManifest(broken)).toEqual([
      'uk catalog has no "fixture.settings.speed"',
      'en catalog has no "fixture.settings.speed"',
    ]);
  });

  it("fails a bad id, a namespace that is not the id, and versions below 1", async () => {
    const manifest = manifestWith();
    const broken = manifestWith({
      id: "Fixture",
      versions: { simVersion: 0, gameProtocol: 1, snapshot: 1 },
      i18n: { ...manifest.i18n, namespace: "fixture" },
    });
    expect(await checkManifest(broken)).toEqual([
      'id "Fixture" is not lowercase letters, digits and "-"',
      "versions.simVersion 0 is not a whole number of at least 1",
      'i18n.namespace "fixture" is not the game id "Fixture"',
    ]);
  });
});

/** A broken decode: reads the count in the wrong byte order. */
function wrongByteOrder(bytes: Uint8Array): Counter | null {
  return bytes.length === 4 ? { count: new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true) } : null;
}

/** A decode that throws on bytes of the wrong length instead of returning null. */
function throwsOnShort(bytes: Uint8Array): Counter {
  if (bytes.length !== 4) throw new Error("short");
  return { count: new DataView(bytes.buffer, bytes.byteOffset).getUint32(0) };
}

describe("the conformance kit on the definition", () => {
  it("fails a broken decode", async () => {
    expect(await definitionProblems({ snapshot: { decode: wrongByteOrder } })).toEqual([
      'decode(encode(state)) is not the state: {"count":1}',
    ]);
  });

  it("fails a decode that throws on bytes that are not a state", async () => {
    expect(await definitionProblems({ snapshot: { decode: throwsOnShort } })).toEqual([
      expect.stringMatching(/^decode throws on bytes that are not a state instead of returning null: .*short/),
    ]);
  });

  it("fails a migrate chain that does not reach the current version", async () => {
    expect(await definitionProblems({ snapshot: { migrate: (from, bytes) => (from === 2 ? bytes : null) } })).toEqual([
      "the sample of snapshot version 1 does not migrate to a state",
    ]);
    const fixtures = definitionFixtures();
    expect(await checkDefinition(V2, { ...fixtures, olderSnapshots: [] })).toEqual([
      "no sample of snapshot version 1: the migrate chain is unchecked from it",
    ]);
    expect(
      await checkDefinition(V2, { ...fixtures, olderSnapshots: [{ version: 2, bytes: new Uint8Array(4) }] }),
    ).toEqual([
      "no sample of snapshot version 1: the migrate chain is unchecked from it",
      "sample of snapshot version 2 is not older than the current 2",
    ]);
  });

  it("fails a migrate that changes current bytes or accepts a version the game never had", async () => {
    expect(await definitionProblems({ snapshot: { migrate: (_from, bytes) => bytes.map((b) => b ^ 1) } })).toEqual([
      expect.stringMatching(/^migrate\(2, bytes\) at the current version does not return the same bytes: /),
      "migrate(0, …) does not return null for a version the game never had",
      "migrate(3, …) does not return null for a version the game never had",
      "the sample of snapshot version 1 does not migrate to a state",
    ]);
  });

  it("fails sync functions that are not deterministic or change their input", async () => {
    let calls = 0;
    expect(await definitionProblems({ sync: { initialState: () => ({ count: calls++ }) } })).toEqual([
      expect.stringMatching(/^sync gives different results for the same input: /),
    ]);
    const mutating = await definitionProblems({
      sync: {
        step: (state, inputs) => {
          Object.assign(inputs, { [inputs.length]: 0 });
          return state;
        },
      },
    });
    expect(mutating).toEqual([expect.stringMatching(/^sync changes its input: /)]);
  });

  it("fails a definition whose manifest, simVersion or seat count is not the game's", async () => {
    expect(
      await definitionProblems({ manifest: manifestWith({ id: "other" }), sync: { simVersion: 2, maxPlayers: 8 } }),
    ).toEqual([
      'definition.manifest is "other", not "fixture"',
      "sync.simVersion 2 is not versions.simVersion 1",
      "sync.maxPlayers 8 is not players.max 4",
    ]);
  });
});

describe("sameData", () => {
  it("compares plain data structurally, whatever the prototype", () => {
    expect(
      sameData({ a: [1, Uint8Array.of(2)] }, Object.assign(Object.create(null), { a: [1, Uint8Array.of(2)] })),
    ).toBe(true);
    expect(sameData(Number.NaN, Number.NaN)).toBe(true);
    expect(sameData(Uint8Array.of(1), [1])).toBe(false);
    expect(sameData([1, 2], [1])).toBe(false);
    expect(sameData({ a: 1 }, { b: 1 })).toBe(false);
    expect(sameData({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameData(1, "1")).toBe(false);
    expect(sameData(null, {})).toBe(false);
  });
});
