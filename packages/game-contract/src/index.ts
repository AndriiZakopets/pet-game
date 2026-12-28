/**
 * The game contract (ADR-0017 → Game contract, as amended by ADR-0007 → Deploy only what changed):
 * the three entry points a game is split into. Types only; `@pet-game/game-contract/testing` is
 * the conformance kit every game runs in its own tests. How to add a game: `../README.md`.
 *
 * - `GameManifest` (`games/<id>/manifest`): what the lobby and the catalog need. It imports neither
 *   the game's `core` nor its `client`, so the standard room server, which imports every manifest,
 *   never pulls in a simulation or a renderer.
 * - `GameDefinition` (`games/<id>/definition`): the manifest plus the sync kit's pure functions and
 *   the snapshot codec. Only the room servers (and the game's own client and bots) import it.
 * - `GameClientModule` (`games/<id>/client`): what the web shell loads lazily once a room is in game.
 *
 * Schemas are typed as Zod's core `$ZodType`, so a manifest can build them with `zod/mini` and stay
 * small in the web shell's bundle, or with `zod` on the server side.
 */
import type { $ZodType } from "zod/v4/core";

/** Where a game runs once it starts; lobbies are always on the standard pool. */
export type HostPool = "standard" | "realtime";

/** The locales every game ships (i18n.md: Ukrainian is the source, English alongside). */
export type Locale = "uk" | "en";

/** A flat message catalog: message ID (`<game id>.<area>.<name>`, i18n.md) → text. */
export type MessageCatalog = Readonly<Record<string, string>>;

export interface GameVersions {
  /** The simulation's version: a change to what a replay plays to bumps it (ADR-0017 → Versions). */
  readonly simVersion: number;
  /** The version of the game's own messages between client and server. */
  readonly gameProtocol: number;
  /** The current snapshot format; `snapshot.migrate` lifts every older one to it. */
  readonly snapshot: number;
}

export interface GamePlayers {
  /** Connected seated players needed to start; `room-core` enforces it at start. */
  readonly min: number;
  /** Seats in a room; `room-core` enforces it at join. There is no platform-wide cap. */
  readonly max: number;
  /** How long a disconnected player keeps the seat; the platform default is 60 s. */
  readonly seatHoldMs?: number;
}

export interface GameSettings<Settings> {
  /** Validates a room's settings (the server on `setSettings`, #47). */
  readonly schema: $ZodType<Settings>;
  /** The settings a new room starts with; they must pass `schema`. */
  readonly defaults: Settings;
  /** Every message ID the lobby's settings section shows (labels, option names). */
  readonly messageKeys: readonly string[];
}

export interface GameCatalogEntry {
  /** Kept out of the catalog (the probe games, ADR-0011); reached with `?game=<id>`. */
  readonly hidden: boolean;
  readonly titleKey: string;
  readonly descriptionKey: string;
  /** The game page's "how to play": one message ID per short paragraph, in reading order (#259). */
  readonly howToPlayKeys?: readonly string[];
  /** The game page's controls: one message ID per line, each a whole sentence (#259). */
  readonly controlsKeys?: readonly string[];
}

export interface GameI18n {
  /** The game's message namespace: its id (i18n.md rule 8). */
  readonly namespace: string;
  /** One lazy catalog per locale, so the shell fetches a game's strings only when it shows the game. */
  readonly catalogs: Readonly<Record<Locale, () => Promise<MessageCatalog>>>;
}

/** What the platform knows about a game without loading its simulation or its client. */
export interface GameManifest<Settings = unknown> {
  /** Stable id: lowercase letters, digits and `-`; also the i18n namespace. */
  readonly id: string;
  readonly versions: GameVersions;
  readonly players: GamePlayers;
  readonly settings: GameSettings<Settings>;
  /** The game's control messages (event kit: actions; realtime kit: control-only messages, #49, #59). */
  readonly messages: $ZodType;
  readonly hosting: { readonly pool: HostPool };
  readonly catalog: GameCatalogEntry;
  readonly i18n: GameI18n;
}

/** The exact binary form of a game's state in the room snapshot (ADR-0017 → Safe points and migration). */
export interface SnapshotCodec<S> {
  encode(state: S): Uint8Array;
  /** `null` when the bytes are not a valid state of the current snapshot version; never throws. */
  decode(bytes: Uint8Array): S | null;
  /**
   * Lifts bytes of snapshot version `from` to the current version; the bytes themselves at the
   * current version; `null` for a version the game never had.
   */
  migrate(from: number, bytes: Uint8Array): Uint8Array | null;
}

/**
 * A game as the room servers run it. Shell glue with no logic of its own: every function it
 * references is pure (research 013 → section 4). `Sync` is the kit's game shape, for example
 * `RealtimeGame<S>` from `@pet-game/sync-realtime`; the contract imports no kit.
 */
export interface GameDefinition<S, Sync> {
  readonly manifest: GameManifest;
  readonly sync: Sync;
  readonly snapshot: SnapshotCodec<S>;
}

/** A game's own strings for the shell's game frame, from the game's namespace. */
export interface GameClientTexts {
  /** The accessible name of the game's surface. */
  readonly label: string;
  /** How to play: the controls. */
  readonly help: string;
  /**
   * The name of the number a round's results show for each player (Hurtom: "Respawns"), the
   * column header of the results table (`RoundResult.players[].value`). Absent: no column.
   */
  readonly resultValue?: string;
}

/**
 * A finished round as the shell shows it (#301): its time and, for each player who played it to
 * the end, one number the game names (`GameClientTexts.resultValue`). A game's client reports it
 * from its authoritative state, never from a prediction, and `null` while the round is played.
 */
export interface RoundResult {
  /** The round's time, from its start to the tick it was finished on. */
  readonly timeMs: number;
  /** In seat order. A seated player missing from it has a seat but did not play the round. */
  readonly players: readonly { readonly seat: number; readonly value: number }[];
}

/**
 * What a game's lazy `client` bundle exports. A kit extends it with how the game mounts (the
 * realtime kit: `RealtimeGameClient` in `@pet-game/sync-realtime/client`).
 */
export interface GameClientModule {
  readonly gameId: string;
  texts(locale: string): GameClientTexts;
  /**
   * The colour (a CSS colour) the game draws the player in `seat` with, for the shell's player
   * list (#262), or `null` for a seat with none. Absent: the game tells its players apart some
   * other way and the list shows no colour. The list names the seat by number too, so the colour
   * is never the only cue.
   */
  seatColour?(seat: number): string | null;
}
