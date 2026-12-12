// Who sits where, from the lobby's member list: the game client's nicknames (`RealtimeLink`).
import type { MemberView } from "@pet-game/room-protocol";

/** The nickname of the member in `seat`, or `null` when no member holds it (a spectator holds none). */
export function nicknameInSeat(members: readonly MemberView[], seat: number): string | null {
  return members.find((m) => m.seat === seat)?.nickname ?? null;
}
