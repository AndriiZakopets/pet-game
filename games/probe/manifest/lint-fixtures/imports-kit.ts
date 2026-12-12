// Must fail lint: a manifest never imports a sync kit, nor its client by a relative path.
import type { RealtimeGame } from "@pet-game/sync-realtime";
import { texts } from "../../client/src/view.ts";

export type Game = RealtimeGame<number>;
export const label = texts("uk").label;
