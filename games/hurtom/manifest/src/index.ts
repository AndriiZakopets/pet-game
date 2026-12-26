/**
 * Hurtom's manifest (ADR-0007 → `games/<id>/manifest`; the game is Гуртом / Hurtom, id `hurtom`,
 * #61): what the web shell and the standard room server know about the game without loading its
 * simulation. Listed on the home page from the MVP demo on (#259); it was hidden while it was built
 * (#82), so the owner's merge of the Release PR is what puts it in production. `?game=hurtom`
 * still reaches it, as `?game=probe-realtime` reaches that hidden game. Schemas use `zod/mini`, so
 * the shell stays small.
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
  // No control messages of its own: the host's restart is the room protocol's `restart` (#301).
  messages: z.never(),
  hosting: { pool: "realtime" },
  catalog: {
    hidden: false,
    titleKey: "hurtom.catalog.title",
    descriptionKey: "hurtom.catalog.description",
    howToPlayKeys: ["hurtom.howTo.goal", "hurtom.howTo.stack", "hurtom.howTo.buttons", "hurtom.howTo.fall"],
    controlsKeys: ["hurtom.controls.move", "hurtom.controls.jump"],
  },
  i18n: {
    namespace: "hurtom",
    catalogs: {
      uk: async () => json(await import("./messages/uk.json", { with: { type: "json" } })),
      en: async () => json(await import("./messages/en.json", { with: { type: "json" } })),
    },
  },
};
