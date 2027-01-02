/**
 * The conformance checks (#43): each returns the problems it finds, as sentences, and an empty list
 * when the game conforms. `describeGameConformance` (`./index.ts`) turns them into a game's tests.
 */
import * as fc from "fast-check";
import { safeParse } from "zod/v4/core";
import type { GameDefinition, GameManifest, Locale, MessageCatalog } from "../index.ts";

export const LOCALES: readonly Locale[] = ["uk", "en"];

const ID = /^[a-z][a-z0-9-]*$/;

/** A sample of an older snapshot version, for the `migrate` chain check. */
export interface OlderSnapshot {
  readonly version: number;
  readonly bytes: Uint8Array;
}

/** What a game hands the kit besides its manifest, to exercise its definition. */
export interface DefinitionFixtures<S, I> {
  readonly definition: GameDefinition<S, unknown>;
  /** Valid states of the game, for the snapshot round trip. */
  readonly states: fc.Arbitrary<S>;
  /** One sample per snapshot version older than the current one (none while it is 1). */
  readonly olderSnapshots: readonly OlderSnapshot[];
  /**
   * Runs the game's pure `sync` functions on an input (for example a script of ticks) and returns
   * what they produced; the kit checks it is the same every time and leaves the input untouched.
   */
  readonly play: (input: I) => unknown;
  readonly inputs: fc.Arbitrary<I>;
  /** fast-check runs per property; the default is 100. */
  readonly numRuns?: number;
}

const isCount = (n: number, least: number) => Number.isInteger(n) && n >= least;

/** The manifest's own fields: id, versions, players, settings, namespace. */
export function checkManifestFields(manifest: GameManifest): string[] {
  const problems: string[] = [];
  if (!ID.test(manifest.id)) problems.push(`id "${manifest.id}" is not lowercase letters, digits and "-"`);
  for (const [name, value] of Object.entries(manifest.versions)) {
    if (!isCount(value, 1)) problems.push(`versions.${name} ${value} is not a whole number of at least 1`);
  }
  const { min, max, seatHoldMs } = manifest.players;
  if (!isCount(min, 1)) problems.push(`players.min ${min} is not a whole number of at least 1`);
  if (!isCount(max, 1)) problems.push(`players.max ${max} is not a whole number of at least 1`);
  if (min > max) problems.push(`players.min ${min} is more than players.max ${max}`);
  if (seatHoldMs !== undefined && !isCount(seatHoldMs, 0)) {
    problems.push(`players.seatHoldMs ${seatHoldMs} is not a whole number of milliseconds`);
  }
  if (!safeParse(manifest.settings.schema, manifest.settings.defaults).success) {
    problems.push("settings.defaults do not pass settings.schema");
  }
  if (manifest.i18n.namespace !== manifest.id) {
    problems.push(`i18n.namespace "${manifest.i18n.namespace}" is not the game id "${manifest.id}"`);
  }
  return problems;
}

/** The catalogs: same keys in every locale, all in the namespace, every key the manifest names present. */
export function checkCatalogs(manifest: GameManifest, catalogs: Readonly<Record<Locale, MessageCatalog>>): string[] {
  const problems: string[] = [];
  const prefix = `${manifest.i18n.namespace}.`;
  const named = [
    manifest.catalog.titleKey,
    manifest.catalog.descriptionKey,
    ...(manifest.catalog.howToPlayKeys ?? []),
    ...(manifest.catalog.controlsKeys ?? []),
    ...manifest.settings.messageKeys,
  ];
  const source = Object.keys(catalogs.uk);
  for (const locale of LOCALES) {
    const catalog = catalogs[locale];
    for (const key of named) {
      if (!Object.hasOwn(catalog, key)) problems.push(`${locale} catalog has no "${key}"`);
    }
    for (const [key, text] of Object.entries(catalog)) {
      if (!key.startsWith(prefix)) problems.push(`${locale} key "${key}" is outside the namespace "${prefix}"`);
      if (typeof text !== "string" || text.trim() === "") problems.push(`${locale} key "${key}" has no text`);
    }
    if (locale === "uk") continue;
    for (const key of source) {
      if (!Object.hasOwn(catalog, key)) problems.push(`${locale} catalog lacks "${key}", which uk has`);
    }
    for (const key of Object.keys(catalog)) {
      if (!Object.hasOwn(catalogs.uk, key)) problems.push(`uk catalog lacks "${key}", which ${locale} has`);
    }
  }
  return problems;
}

/** Loads the manifest's lazy catalogs and checks everything about the manifest. */
export async function checkManifest(manifest: GameManifest): Promise<string[]> {
  const [uk, en] = await Promise.all([manifest.i18n.catalogs.uk(), manifest.i18n.catalogs.en()]);
  return [...checkManifestFields(manifest), ...checkCatalogs(manifest, { uk, en })];
}

/** The elements of an array or the bytes of a typed array; `null` for any other object. */
function listOf(value: object): readonly unknown[] | null {
  if (ArrayBuffer.isView(value)) return [...new Uint8Array(value.buffer, value.byteOffset, value.byteLength)];
  return Array.isArray(value) ? value : null;
}

/**
 * Structural equality of plain data: primitives by `Object.is`, arrays and typed arrays element by
 * element, objects by own enumerable keys whatever their prototype (fast-check builds records
 * without one).
 */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const listA = listOf(a);
  const listB = listOf(b);
  if (listA !== null || listB !== null) {
    if (listA === null || listB === null || listA.length !== listB.length || a.constructor !== b.constructor) {
      return false;
    }
    return listA.every((item, i) => sameData(item, listB[i]));
  }
  const entriesA = Object.entries(a);
  const entriesB = new Map(Object.entries(b));
  if (entriesA.length !== entriesB.size) return false;
  return entriesA.every(([key, value]) => entriesB.has(key) && sameData(value, entriesB.get(key)));
}

/**
 * The first counterexample of a property (shrunk), with what it threw if it threw; `null` when it holds.
 * fast-check 5 runs every property through `assert`, which returns a promise and reports a failure
 * by rejecting, so a plugin reads the run details instead (there is no `check`).
 */
async function counterexample<T>(
  arbitrary: fc.Arbitrary<T>,
  holds: (value: T) => boolean,
  numRuns: number,
): Promise<string | null> {
  let thrown: unknown = undefined;
  const guarded = (value: T) => {
    try {
      thrown = undefined;
      return holds(value);
    } catch (error) {
      thrown = error;
      return false;
    }
  };
  let details: fc.RunDetails<[T]> | null = null;
  const capture: fc.Plugin<[T]> = () => ({
    onAllRunsComplete: (runDetails) => {
      details = runDetails;
    },
  });
  // A failed run rejects, and the details name the failure: the rejection carries nothing more.
  await fc.assert(fc.property(arbitrary, guarded), { numRuns, plugins: [capture] }).catch(() => undefined);
  const run = details as fc.RunDetails<[T]> | null;
  if (run === null || !run.failed || run.counterexample === null) return null;
  const [example] = run.counterexample;
  guarded(example);
  const shown = fc.stringify(example).replace("__proto__:null,", "");
  return thrown === undefined
    ? shown
    : `${shown} (threw ${thrown instanceof Error ? thrown.message : JSON.stringify(thrown)})`;
}

const sameBytes = (a: Uint8Array | null, b: Uint8Array) => a !== null && sameData(a, b);

/** The definition: it names its manifest, its codec round-trips, `migrate` reaches the current version, `sync` is pure. */
export async function checkDefinition<S, I>(
  manifest: GameManifest,
  fixtures: DefinitionFixtures<S, I>,
): Promise<string[]> {
  const { definition, states, olderSnapshots, play, inputs } = fixtures;
  const numRuns = fixtures.numRuns ?? 100;
  const { snapshot } = definition;
  const current = manifest.versions.snapshot;
  const problems: string[] = [];
  const fail = (what: string, example: string | null) => {
    if (example !== null) problems.push(`${what}: ${example}`);
  };

  if (definition.manifest.id !== manifest.id) {
    problems.push(`definition.manifest is "${definition.manifest.id}", not "${manifest.id}"`);
  }
  // The kit's own copy of the version and the seat count, where the kit's game shape has them.
  const sync: unknown = definition.sync;
  const own = (key: string): unknown =>
    typeof sync === "object" && sync !== null && Object.hasOwn(sync, key) ? Reflect.get(sync, key) : undefined;
  const simVersion = own("simVersion");
  const maxPlayers = own("maxPlayers");
  if (simVersion !== undefined && simVersion !== manifest.versions.simVersion) {
    problems.push(
      `sync.simVersion ${JSON.stringify(simVersion)} is not versions.simVersion ${manifest.versions.simVersion}`,
    );
  }
  if (maxPlayers !== undefined && maxPlayers !== manifest.players.max) {
    problems.push(`sync.maxPlayers ${JSON.stringify(maxPlayers)} is not players.max ${manifest.players.max}`);
  }

  fail(
    "decode(encode(state)) is not the state",
    await counterexample(states, (s) => sameData(snapshot.decode(snapshot.encode(s)), s), numRuns),
  );
  fail(
    "decode throws on bytes that are not a state instead of returning null",
    await counterexample(fc.uint8Array({ maxLength: 256 }), (b) => (snapshot.decode(b), true), numRuns),
  );
  fail(
    `migrate(${current}, bytes) at the current version does not return the same bytes`,
    await counterexample(
      states,
      (s) => sameBytes(snapshot.migrate(current, snapshot.encode(s)), snapshot.encode(s)),
      numRuns,
    ),
  );
  for (const unknown of [0, current + 1]) {
    if (snapshot.migrate(unknown, new Uint8Array()) !== null) {
      problems.push(`migrate(${unknown}, …) does not return null for a version the game never had`);
    }
  }
  for (let version = 1; version < current; version++) {
    if (!olderSnapshots.some((o) => o.version === version)) {
      problems.push(`no sample of snapshot version ${version}: the migrate chain is unchecked from it`);
    }
  }
  for (const older of olderSnapshots) {
    if (!isCount(older.version, 1) || older.version >= current) {
      problems.push(`sample of snapshot version ${older.version} is not older than the current ${current}`);
      continue;
    }
    const lifted = snapshot.migrate(older.version, older.bytes);
    if (lifted === null || snapshot.decode(lifted) === null) {
      problems.push(`the sample of snapshot version ${older.version} does not migrate to a state`);
    }
  }

  fail(
    "sync gives different results for the same input",
    await counterexample(
      inputs,
      (input) => sameData(play(structuredClone(input)), play(structuredClone(input))),
      numRuns,
    ),
  );
  fail(
    "sync changes its input",
    await counterexample(
      inputs,
      // The game gets a copy: a game that mutates must not change fast-check's own value.
      (input) => {
        const copy = structuredClone(input);
        play(copy);
        return sameData(copy, input);
      },
      numRuns,
    ),
  );
  return problems;
}
