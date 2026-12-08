import { MIN_PROTOCOL_VERSION, PROTOCOL_VERSION, type ProtocolRange } from "./messages.ts";

/**
 * The handshake's version choice (ADR-0017 → Versions): the highest version both sides speak,
 * or `null` when the ranges do not overlap and the server must `reject`.
 */
export function negotiateProtocol(
  client: ProtocolRange,
  server: ProtocolRange = { min: MIN_PROTOCOL_VERSION, max: PROTOCOL_VERSION },
): number | null {
  const version = Math.min(client.max, server.max);
  return version >= Math.max(client.min, server.min) ? version : null;
}
