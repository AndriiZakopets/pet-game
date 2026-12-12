import { describeManifestConformance } from "@pet-game/game-contract/testing";
import { probeEvent } from "./index.ts";

// `probe-event` has no definition until the event kit exists (#59). `probe-realtime` runs the
// kit with its definition, in `@pet-game/probe-definition`.
describeManifestConformance(probeEvent);
