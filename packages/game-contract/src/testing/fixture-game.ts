// A fixture game for the kit's own tests: a counter every tick adds the seats' inputs to. Its parts
// are built so each test can break exactly one (a decode, a catalog key, a version) and see the
// kit catch it.
import * as fc from "fast-check";
import * as z from "zod/mini";
import type { GameDefinition, GameManifest, MessageCatalog, SnapshotCodec } from "../index.ts";
import type { DefinitionFixtures } from "./checks.ts";

export interface Counter {
  readonly count: number;
}

export interface CounterSync {
  readonly simVersion: number;
  readonly maxPlayers: number;
  initialState(): Counter;
  step(state: Counter, inputs: readonly number[]): Counter;
}

export const UK: MessageCatalog = {
  "fixture.catalog.title": "Лічильник",
  "fixture.catalog.description": "Тестова гра",
  "fixture.settings.rounds": "Раунди",
};
export const EN: MessageCatalog = {
  "fixture.catalog.title": "Counter",
  "fixture.catalog.description": "A test game",
  "fixture.settings.rounds": "Rounds",
};

export function manifestWith(
  change: Partial<GameManifest<{ rounds: number }>> = {},
  catalogs: { uk?: MessageCatalog; en?: MessageCatalog } = {},
): GameManifest<{ rounds: number }> {
  return {
    id: "fixture",
    versions: { simVersion: 1, gameProtocol: 1, snapshot: 1 },
    players: { min: 1, max: 4 },
    settings: {
      schema: z.object({ rounds: z.number().check(z.int(), z.minimum(1)) }),
      defaults: { rounds: 3 },
      messageKeys: ["fixture.settings.rounds"],
    },
    messages: z.never(),
    hosting: { pool: "realtime" },
    catalog: { hidden: true, titleKey: "fixture.catalog.title", descriptionKey: "fixture.catalog.description" },
    i18n: {
      namespace: "fixture",
      catalogs: { uk: async () => catalogs.uk ?? UK, en: async () => catalogs.en ?? EN },
    },
    ...change,
  };
}

const sync: CounterSync = {
  simVersion: 1,
  maxPlayers: 4,
  initialState: () => ({ count: 0 }),
  step: (state, inputs) => ({ count: (state.count + inputs.reduce((sum, i) => sum + i, 0)) >>> 0 }),
};

/** Version 2 stores the count in 4 bytes; version 1 stored it in 2. */
const codec: SnapshotCodec<Counter> = {
  encode: ({ count }) => {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, count);
    return bytes;
  },
  decode: (bytes) => (bytes.length === 4 ? { count: new DataView(bytes.buffer, bytes.byteOffset).getUint32(0) } : null),
  migrate: (from, bytes) => {
    if (from === 2) return bytes;
    if (from === 1 && bytes.length === 2) return Uint8Array.of(0, 0, bytes[0] ?? 0, bytes[1] ?? 0);
    return null;
  },
};

export function definitionFixtures(
  change: { sync?: Partial<CounterSync>; snapshot?: Partial<SnapshotCodec<Counter>>; manifest?: GameManifest } = {},
): DefinitionFixtures<Counter, number[][]> {
  const definition: GameDefinition<Counter, CounterSync> = {
    manifest: change.manifest ?? manifestWith({ versions: { simVersion: 1, gameProtocol: 1, snapshot: 2 } }),
    sync: { ...sync, ...change.sync },
    snapshot: { ...codec, ...change.snapshot },
  };
  return {
    definition,
    states: fc.record({ count: fc.nat({ max: 0xffff_ffff }) }),
    olderSnapshots: [{ version: 1, bytes: Uint8Array.of(1, 2) }],
    inputs: fc.array(fc.array(fc.nat({ max: 15 }), { maxLength: 4 }), { maxLength: 50 }),
    play: (ticks) =>
      ticks.reduce((state, inputs) => definition.sync.step(state, inputs), definition.sync.initialState()),
    numRuns: 50,
  };
}
