// Must pass lint: a manifest imports the contract and a schema library.
import type { GameManifest } from "@pet-game/game-contract";
import * as z from "zod/mini";

export const schema = z.strictObject({});
export type Manifest = GameManifest;
