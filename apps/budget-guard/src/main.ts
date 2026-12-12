// The deployed function's entry (deploy/package.json `main`). Registering the guard as a CloudEvent
// function fixes its signature: the Functions Framework otherwise takes it from
// FUNCTION_SIGNATURE_TYPE, and with `event` it passes the bare Pub/Sub message instead of the
// CloudEvent, so every message was ignored (#143). The name is `build_config.entry_point`.
import { cloudEvent } from "@google-cloud/functions-framework";
import { budgetGuard } from "./index.ts";

cloudEvent("budgetGuard", budgetGuard);
