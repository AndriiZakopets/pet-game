/**
 * Manifests of the probe game (ADR-0011 → Probe game): the test-only game platform tests and
 * production smoke use, hidden from the catalog. `probe-event` runs on the standard pool (#138);
 * `probe-realtime` is the squares of the walking skeleton on the realtime pool (#139). Schemas use
 * `zod/mini`, so the web shell, which imports every manifest, stays small.
 */
import type { GameManifest, GameSettings, MessageCatalog } from "@pet-game/game-contract";
import * as z from "zod/mini";

/** Neither probe game has settings. */
const NO_SETTINGS: GameSettings<Record<string, never>> = {
  schema: z.strictObject({}),
  defaults: {},
  messageKeys: [],
};

const json = (module: { readonly default: MessageCatalog }) => module.default;

export const probeEvent: GameManifest<Record<string, never>> = {
  id: "probe-event",
  versions: { simVersion: 1, gameProtocol: 1, snapshot: 1 },
  players: { min: 1, max: 8 },
  settings: NO_SETTINGS,
  messages: z.never(),
  hosting: { pool: "standard" },
  catalog: { hidden: true, titleKey: "probe-event.catalog.title", descriptionKey: "probe-event.catalog.description" },
  i18n: {
    namespace: "probe-event",
    catalogs: {
      uk: async () => json(await import("./messages/probe-event/uk.json", { with: { type: "json" } })),
      en: async () => json(await import("./messages/probe-event/en.json", { with: { type: "json" } })),
    },
  },
};

export const probeRealtime: GameManifest<Record<string, never>> = {
  id: "probe-realtime",
  // The squares' SIM_VERSION in `@pet-game/probe-core`; the conformance kit checks they agree.
  versions: { simVersion: 1, gameProtocol: 1, snapshot: 1 },
  players: { min: 1, max: 8 },
  settings: NO_SETTINGS,
  messages: z.never(),
  hosting: { pool: "realtime" },
  catalog: {
    hidden: true,
    titleKey: "probe-realtime.catalog.title",
    descriptionKey: "probe-realtime.catalog.description",
  },
  i18n: {
    namespace: "probe-realtime",
    catalogs: {
      uk: async () => json(await import("./messages/probe-realtime/uk.json", { with: { type: "json" } })),
      en: async () => json(await import("./messages/probe-realtime/en.json", { with: { type: "json" } })),
    },
  },
};
