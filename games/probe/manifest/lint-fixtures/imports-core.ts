// Must fail lint: a manifest never imports its core (engineering.md → Package boundaries).
import { SIM_VERSION } from "@pet-game/probe-core";

export const version = SIM_VERSION;
