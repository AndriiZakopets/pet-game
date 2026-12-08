/**
 * The game contract (ADR-0017 → Game contract; ADR-0007 splits it into a lobby-facing manifest
 * and a runtime definition). Minimal for now: the manifest fields the lobby needs. Phase C turns
 * the rest of the sketch in research 013 → section 4 into code. Types only.
 */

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
