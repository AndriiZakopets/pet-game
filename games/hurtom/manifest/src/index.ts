/**
 * Hurtom's manifest (ADR-0007 → `games/<id>/manifest`; the game is Гуртом / Hurtom, id `hurtom`,
 * #61): what the web shell and the standard room server know about the game without loading its
 * simulation. Hidden from the catalog until the owner releases it (#82): hidden means not listed,
 * so `?game=hurtom` reaches it wherever the build runs, as `?game=probe-realtime` does (a local
 * stack, staging, and production after the next Release PR). Schemas use `zod/mini`, so the shell
 * stays small.
 */
import type { GameManifest, GameSettings, MessageCatalog } from "@pet-game/game-contract";
import * as z from "zod/mini";

/**
 * No settings yet: the MVP plays one level, chosen in the definition (`LEVEL_ID`), until the demo
 * level (#263) and the settings form (#44) exist (decided by agent, 2026-12-26, #300).
 */
const NO_SETTINGS: GameSettings<Record<string, never>> = {
  schema: z.strictObject({}),
  defaults: {},
  messageKeys: [],
};

const json = (module: { readonly default: MessageCatalog }) => module.default;

export const hurtom: GameManifest<Record<string, never>> = {
  id: "hurtom",
  // `SIM_VERSION` and `SNAPSHOT_CODEC_VERSION` of `@pet-game/hurtom-core`; the conformance kit checks
  // the first against the definition, the definition's tests the second.
  versions: { simVersion: 6, gameProtocol: 1, snapshot: 1 },
  // Research 013 → section 6: two to eight players, a seat held for a minute after a drop.
  players: { min: 2, max: 8, seatHoldMs: 60_000 },
  settings: NO_SETTINGS,
  // No control messages yet: the host's `restart` is #301's.
  messages: z.never(),
  hosting: { pool: "realtime" },
  catalog: { hidden: true, titleKey: "hurtom.catalog.title", descriptionKey: "hurtom.catalog.description" },
  i18n: {
    namespace: "hurtom",
    catalogs: {
      uk: async () => json(await import("./messages/uk.json", { with: { type: "json" } })),
      en: async () => json(await import("./messages/en.json", { with: { type: "json" } })),
    },
  },
};
