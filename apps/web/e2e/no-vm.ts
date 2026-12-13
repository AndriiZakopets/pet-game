// The e2e stack's standard room server with no realtime pool behind it (`playwright.config.ts`):
// a room started there stays Starting until the start timeout (e2e/starting.spec.ts).
export const NO_VM_PORT = 8789;
export const NO_VM_START_TIMEOUT_MS = 6_000;
