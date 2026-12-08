import type { Room } from "@pet-game/room-core";
import type { RoomView } from "./messages.ts";

/** The lobby view of a room: what every member may see (no token hashes, no timers). */
export function toRoomView(room: Room): RoomView {
  return {
    code: room.code,
    gameId: room.gameId,
    status: room.status,
    hostId: room.hostId,
    maxPlayers: room.limits.maxPlayers,
    members: room.members.map((m) => ({
      playerId: m.playerId,
      nickname: m.nickname,
      seat: m.seat,
      connected: m.connected,
    })),
  };
}
