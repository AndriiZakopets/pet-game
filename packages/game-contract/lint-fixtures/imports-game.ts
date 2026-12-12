// Must fail lint: the platform never imports a game (engineering.md → Package boundaries).
import { probeEvent } from "@pet-game/probe-manifest";
import { probeRealtimeDefinition } from "@pet-game/probe-definition";

export const games = [probeEvent, probeRealtimeDefinition.manifest];
