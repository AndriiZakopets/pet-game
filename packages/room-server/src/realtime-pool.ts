// The HTTP adapter of the `RealtimePool` port (`ports.ts`): the pool's build from its room
// server's `/health`, and the VM start from the caller (`instanceStarter` in the cloud, nothing
// locally, where `pnpm dev` runs the realtime room server itself).
import type { RealtimePool } from "./ports.ts";

/** `wake` absent: nothing to start (a local or CI stack). */
export function httpRealtimePool(options: { readonly wake?: () => Promise<void> } = {}): RealtimePool {
  return {
    wake: options.wake ?? (() => Promise.resolve()),
    build: realtimeBuild,
  };
}

/** The realtime pool's build from `/health`, or `null` when it does not answer in time as the realtime pool. */
async function realtimeBuild(url: string, timeoutMs: number): Promise<string | null> {
  try {
    const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    const body: unknown = await response.json();
    if (!response.ok || typeof body !== "object" || body === null) return null;
    if (!("pool" in body) || body.pool !== "realtime" || !("build" in body) || typeof body.build !== "string")
      return null;
    return body.build;
  } catch {
    return null;
  }
}
