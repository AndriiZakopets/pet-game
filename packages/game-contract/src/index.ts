/**
 * The game contract (ADR-0017 → Game contract; ADR-0007 splits it into a lobby-facing manifest
 * and a runtime definition). Minimal for now: the manifest fields the lobby needs and the browser
 * client of a realtime game (`RealtimeGameClient`, mounted by the web shell after the start
 * hand-off). Phase C turns the rest of the sketch in research 013 → section 4 into code. Types only.
 */
import type { RealtimeConfig } from "@pet-game/sync-realtime";

/** Where a game runs once it starts; lobbies are always on the standard pool. */
export type HostPool = "standard" | "realtime";

/** What the platform knows about a game without loading its simulation. */
export interface GameManifest {
  /** Stable id, also the game's i18n namespace (i18n.md rule 8). */
  readonly id: string;
  readonly players: {
    readonly min: number;
    /** Seats in a room. */
    readonly max: number;
    /** How long a disconnected player keeps the seat; the platform default is 60 s. */
    readonly seatHoldMs?: number;
  };
  readonly hosting: { readonly pool: HostPool };
  /** `hidden`: kept out of the catalog (the probe game, ADR-0011). */
  readonly catalog: { readonly hidden: boolean };
}

/** A WebRTC signal for the game channel, relayed over the control channel (`room-protocol`'s `RtcSignal`). */
export type GameSignal =
  | { readonly kind: "offer" | "answer"; readonly sdp: string }
  | { readonly kind: "candidate"; readonly candidate: string; readonly mid: string };

/**
 * What the platform gives a realtime game's client once its room is in game on the realtime pool:
 * the seat, the kit's settings from the server's `realtime` welcome, and the game channel.
 */
export interface RealtimeLink {
  /** The player's seat; `null` for a spectator. */
  readonly seat: number | null;
  readonly tickHz: number;
  readonly simVersion: number;
  /** The kit's tunables as the server sent them. */
  readonly config: RealtimeConfig;
  /** Sends a game message over the control channel's WebSocket (binary frame). */
  sendReliable(bytes: Uint8Array<ArrayBuffer>): void;
  sendSignal(signal: GameSignal): void;
  /** Subscribes to game messages from the WebSocket; returns the unsubscribe function. */
  onMessage(handler: (bytes: Uint8Array) => void): () => void;
  onSignal(handler: (signal: GameSignal) => void): () => void;
}

/** What the platform shows around a running game client. */
export type GameClientStatus = "syncing" | "playing" | "frozen" | "outdated";

/** A game's own strings for the platform's game frame, from the game's message namespace. */
export interface GameClientTexts {
  /** The accessible name of the game's surface. */
  readonly label: string;
  /** How to play: the controls. */
  readonly help: string;
}

/** A realtime game's lazy client bundle (`games/<id>/client`). `Host` is the surface it draws on. */
export interface RealtimeGameClient<Host> {
  readonly gameId: string;
  texts(locale: string): GameClientTexts;
  /** Starts drawing and sending inputs; `stop` ends both and closes the game channel's DataChannel. */
  mount(host: Host, link: RealtimeLink, onStatus: (status: GameClientStatus) => void): { stop(): void };
}
