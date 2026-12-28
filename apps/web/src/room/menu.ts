// The in-game menu's pure parts (#262): which key opens it, which items it has for a player, and
// the player list it shows. The dialog itself is `pages/GameMenu.tsx`.
import type { MemberView } from "@pet-game/room-protocol";

/** The fields of a `KeyboardEvent` that decide whether the key is the menu key. */
export interface MenuKeyPress {
  readonly code: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  /** An IME's composition ends with Escape: that press is the IME's, not the menu's. */
  readonly isComposing?: boolean;
  /** A held key's auto-repeat: only the first press counts, or a held Esc would flicker the menu. */
  readonly repeat?: boolean;
}

/**
 * Whether the key opens the menu: Escape by itself. With a modifier it stays the browser's, and
 * during an IME composition it belongs to the IME (accessibility.md rule 1: never trap a key). A
 * held key's auto-repeat is not a press.
 */
export function isMenuKey(key: MenuKeyPress): boolean {
  if (key.altKey || key.ctrlKey || key.metaKey || key.shiftKey || key.isComposing === true || key.repeat === true)
    return false;
  return key.code === "Escape";
}

export type MenuItem = "resume" | "restart" | "leave";

/**
 * The menu's items in order. Only the host restarts the level (design.md → Falling out, respawn
 * and restart; the server answers `not-host` to anyone else), so the others see no Restart item.
 */
export function menuItems(isHost: boolean): readonly MenuItem[] {
  return isHost ? ["resume", "restart", "leave"] : ["resume", "leave"];
}

export interface PlayerRow {
  readonly playerId: string;
  readonly nickname: string;
  /** 0-based seat; `null` for a spectator. */
  readonly seat: number | null;
  readonly isHost: boolean;
  readonly isYou: boolean;
  readonly connected: boolean;
  /** The seat's colour in the game, or `null` for a spectator or a game with no colours. */
  readonly colour: string | null;
}

/**
 * The player list: seated players by seat number, then spectators in the order the room lists
 * them, each with the seat's colour the game gives (`GameClientModule.seatColour`).
 */
export function playerRows(
  members: readonly MemberView[],
  hostId: string | null,
  you: string | null,
  seatColour: (seat: number) => string | null,
): PlayerRow[] {
  const row = (m: MemberView): PlayerRow => ({
    playerId: m.playerId,
    nickname: m.nickname,
    seat: m.seat,
    isHost: m.playerId === hostId,
    isYou: m.playerId === you,
    connected: m.connected,
    colour: m.seat === null ? null : seatColour(m.seat),
  });
  const seated = members.filter((m) => m.seat !== null).toSorted((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
  return [...seated, ...members.filter((m) => m.seat === null)].map(row);
}
