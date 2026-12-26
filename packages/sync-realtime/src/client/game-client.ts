/**
 * The browser side of a realtime game (ADR-0007 → `games/<id>/client`): what the web shell gives
 * a game's lazy client bundle once its room runs on the realtime pool, and what the bundle
 * offers back. It lives in the kit, not in `game-contract`, because only realtime games have it
 * (engineering.md → realtime-only infrastructure is never a platform requirement).
 */
import type { GameClientModule, GameClientTexts, RoundResult } from "@pet-game/game-contract";
import type { GameSignal, RealtimeConfig } from "@pet-game/sync-realtime";

export type { GameClientTexts, RoundResult };

/** The seat, the kit's settings from the server's `realtime` welcome, the players' nicknames and the game channel. */
export interface RealtimeLink {
  /** The player's seat; `null` for a spectator. */
  readonly seat: number | null;
  readonly tickHz: number;
  readonly simVersion: number;
  /**
   * The game channel version of the connection: the room protocol version its handshake
   * negotiated (live-compatibility.md rule 2). Pass it to `RealtimeClient` as `channelVersion`.
   */
  readonly channelVersion: number;
  /** The kit's tunables as the server sent them. */
  readonly config: RealtimeConfig;
  /**
   * The nickname of the player in `seat` now, from the room's member list, or `null` for an
   * empty seat. Read it every frame: it follows joins and leaves without a remount. The server
   * has validated it (`room-core`'s `normalizeNickname`); draw it as text only, never as markup.
   */
  nicknameOf(seat: number): string | null;
  /** Sends a game message over the control channel's WebSocket (binary frame). */
  sendReliable(bytes: Uint8Array<ArrayBuffer>): void;
  sendSignal(signal: GameSignal): void;
  /** Subscribes to game messages from the WebSocket; returns the unsubscribe function. */
  onMessage(handler: (bytes: Uint8Array) => void): () => void;
  onSignal(handler: (signal: GameSignal) => void): () => void;
}

/**
 * What the web shell shows around a running game client. The client refuses the snapshots of a
 * room whose `simVersion` differs from its game's (ADR-0005 → Decision 5), in one of two ways:
 * `outdated`, when this page's game is older than the room's (a reload loads the newer one), and
 * `roomOutdated`, when it is newer (the room finishes its game on the previous build, #299).
 */
export type GameClientStatus = "syncing" | "playing" | "frozen" | "outdated" | "roomOutdated";

/**
 * How a game's own `simVersion` stands against the room's: `null` when they are equal. A game's
 * `simVersion` only grows (ADR-0017 → Versions), so the larger one is the newer game.
 */
export function simVersionMismatch(own: number, room: number): "outdated" | "roomOutdated" | null {
  if (own === room) return null;
  return own < room ? "outdated" : "roomOutdated";
}

/** A realtime game's lazy client bundle (the contract's `GameClientModule`). `Host` is the surface it draws on. */
export interface RealtimeGameClient<Host> extends GameClientModule {
  /**
   * Starts drawing and sending inputs; `stop` ends both and closes the game channel's DataChannel.
   * `onResult` hears the round's result whenever it changes: once the server has the round
   * finished, and `null` again when it starts over (the host's restart, #301).
   */
  mount(
    host: Host,
    link: RealtimeLink,
    onStatus: (status: GameClientStatus) => void,
    onResult?: (result: RoundResult | null) => void,
  ): { stop(): void };
}
