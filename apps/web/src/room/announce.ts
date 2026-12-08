// What the lobby announces to screen readers (accessibility.md rule 6): joins, leaves, members
// going away and coming back, and a new host. Pure: compares two consecutive views.
import type { RoomView } from "@pet-game/room-protocol";

export type Announcement =
  | { readonly kind: "joined" | "left" | "wentAway" | "cameBack"; readonly nickname: string }
  | { readonly kind: "newHost"; readonly nickname: string };

/** Changes from `before` to `after`, leaving out the player's own (`you`). */
export function announcements(before: RoomView | null, after: RoomView, you: string): Announcement[] {
  if (before === null) return [];
  const found: Announcement[] = [];
  const old = new Map(before.members.map((m) => [m.playerId, m]));
  const now = new Map(after.members.map((m) => [m.playerId, m]));
  for (const m of after.members) {
    if (m.playerId === you) continue;
    const previous = old.get(m.playerId);
    if (previous === undefined) found.push({ kind: "joined", nickname: m.nickname });
    else if (previous.connected && !m.connected) found.push({ kind: "wentAway", nickname: m.nickname });
    else if (!previous.connected && m.connected) found.push({ kind: "cameBack", nickname: m.nickname });
  }
  for (const m of before.members) {
    if (m.playerId !== you && !now.has(m.playerId)) found.push({ kind: "left", nickname: m.nickname });
  }
  if (after.hostId !== before.hostId && after.hostId !== null) {
    const host = now.get(after.hostId);
    if (host !== undefined) found.push({ kind: "newHost", nickname: host.nickname });
  }
  return found;
}
