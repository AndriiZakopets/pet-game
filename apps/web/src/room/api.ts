// The room server's HTTP API, from the browser.
import type { CreateRoomRequest } from "@pet-game/room-protocol";
import { loadConfig } from "../config.ts";

export type CreateResult =
  | { readonly ok: true; readonly code: string }
  | { readonly ok: false; readonly reason: "rate-limited" | "unreachable" | "failed" };

export async function createRoom(gameId: string): Promise<CreateResult> {
  const { roomServerUrl } = await loadConfig();
  let response: Response;
  try {
    response = await fetch(`${roomServerUrl}/api/rooms`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gameId } satisfies CreateRoomRequest),
    });
  } catch {
    return { ok: false, reason: "unreachable" };
  }
  if (response.status === 429) return { ok: false, reason: "rate-limited" };
  if (response.status !== 201) return { ok: false, reason: "failed" };
  const body: unknown = await response.json().catch(() => null);
  if (typeof body !== "object" || body === null || !("code" in body) || typeof body.code !== "string") {
    return { ok: false, reason: "failed" };
  }
  return { ok: true, code: body.code };
}
