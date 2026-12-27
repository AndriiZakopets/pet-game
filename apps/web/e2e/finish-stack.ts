// The e2e stack's finish pair (`playwright.config.ts`, #301): a standard room server whose rooms
// start on a realtime room server that plays Hurtom's `test-room` level (`--hurtom-level`, a
// local-only flag), whose exit is a walk to the right against the wall. Two players holding the
// right arrow finish it, so results.spec.ts reaches a finished game without the demo level's co-op
// steps. Pages reach the pair by a rewritten config.json.
export const FINISH_PORT = 8790;
export const FINISH_REALTIME_PORT = 8791;
