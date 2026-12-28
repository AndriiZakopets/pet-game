// The game frame of a room in game (ADR-0017): loads the game's client lazily, gives it the
// room's game channel and a canvas, and shows the game's status around it. The canvas takes the
// keyboard when focused; the game's own strings name it and explain the controls. The game reads
// each seat's nickname from the member list as it is now, so a join or a leave needs no remount;
// the lobby's member list beside it names every seat in text. While the
// control channel reconnects the frame stays, frozen, so the player keeps their place and focus.
//
// A finished round shows its results above the game (#301): announced in a live region, with focus
// moved to them from the game, "Play again" for the host and "waiting for the host" for the others,
// and back to the game once the host plays again. The room stays In game meanwhile (#300).
//
// The in-game menu (#262, `GameMenu.tsx`) opens from its button or with Esc anywhere in the frame;
// it pauses nothing, and the game lets go of the keys held when the field loses focus.
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { Button } from "react-aria-components";
import { FormattedMessage } from "react-intl";
import type { RoundResult } from "@pet-game/game-contract";
import type { ErrorReason, MemberView } from "@pet-game/room-protocol";
import type { GameClientStatus, RealtimeGameClient, RealtimeLink } from "@pet-game/sync-realtime/client";
import type { RoomConnection } from "../room/connection.ts";
import { gameById, realtimeClientLoader } from "../games.ts";
import { gameStatusMessage, shownStatus } from "../room/game-status.ts";
import { isMenuKey, playerRows } from "../room/menu.ts";
import { type ShownResult, formatDuration, joinedAfterFinish, needsPlayers, shownResult } from "../room/results.ts";
import { nicknameInSeat } from "../room/seats.ts";
import type { RealtimeWelcome } from "../room/state.ts";
import { GameMenu, MenuButton } from "./GameMenu.tsx";

/** A restart that gets no answer and no new round within this long fails: the host may press again. */
const RESTART_WAIT_MS = 5_000;

type Loaded =
  | { readonly phase: "loading" }
  | { readonly phase: "failed" }
  | { readonly phase: "ready"; readonly client: RealtimeGameClient<HTMLCanvasElement> };

export interface GameViewProps {
  readonly gameId: string;
  readonly seat: number | null;
  /** The room's members now: the game draws each seat's nickname. */
  readonly members: readonly MemberView[];
  readonly welcome: RealtimeWelcome;
  readonly connection: RoomConnection;
  /** False while the control channel reconnects: the game shows as frozen. */
  readonly connected: boolean;
  readonly locale: string;
  /** Whether this player is the room's host: the one who plays again and restarts the level. */
  readonly isHost: boolean;
  /** The room's host and this player, by id: the menu's player list tags them. */
  readonly hostId: string | null;
  readonly you: string | null;
  /** The server's answer to the player's last request (a refused restart); `null` for none. */
  readonly error: ErrorReason | null;
  /** The host's "Play again": the room protocol's `restart`. */
  readonly onRestart: () => void;
  /** The menu's "Leave the room": leaves the room and goes back to the game's page. */
  readonly onLeave: () => void;
  /** The game's minimum of players: fewer seated cannot finish it (the manifest's `players.min`). */
  readonly minPlayers: number;
}

export function GameView(props: GameViewProps) {
  const { gameId, seat, members, welcome, connection, connected, locale } = props;
  const [loaded, setLoaded] = useState<Loaded>({ phase: "loading" });
  const [status, setStatus] = useState<GameClientStatus>("syncing");
  const [reported, setReported] = useState<RoundResult | null>(null);
  const [result, setResult] = useState<ShownResult | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [restartAsked, setRestartAsked] = useState(false);
  const frame = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const results = useRef<HTMLElement>(null);
  const help = useRef<HTMLParagraphElement>(null);
  const focused = useRef(false);
  const helpId = useId();
  const roster = useRef(members);
  roster.current = members;

  // Esc anywhere in the frame opens the menu; once open, the dialog closes itself on Esc.
  useEffect(() => {
    const section = frame.current;
    if (section === null) return () => {};
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isMenuKey(event)) return;
      event.preventDefault();
      setMenuOpen(true);
    };
    section.addEventListener("keydown", onKeyDown);
    return () => section.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const load = realtimeClientLoader(gameId);
    let current = true;
    if (load === null) {
      setLoaded({ phase: "failed" });
      return () => {};
    }
    load().then(
      (client) => current && setLoaded({ phase: "ready", client }),
      () => current && setLoaded({ phase: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [gameId]);

  useEffect(() => {
    const surface = canvas.current;
    if (loaded.phase !== "ready" || surface === null) return () => {};
    const link: RealtimeLink = {
      seat,
      ...welcome,
      ...connection.game,
      nicknameOf: (taken) => nicknameInSeat(roster.current, taken),
    };
    const game = loaded.client.mount(surface, link, setStatus, setReported);
    // The game takes focus once, when it first appears; a later remount leaves focus alone.
    // The page scrolls the least that shows the controls line under the field, then the field
    // itself, which wins when the window is too short for both (the stylesheet sizes the field to
    // leave room for the line).
    if (!focused.current) {
      focused.current = true;
      surface.focus({ preventScroll: true });
      help.current?.scrollIntoView({ block: "nearest" });
      surface.scrollIntoView({ block: "nearest" });
    }
    return () => game.stop();
  }, [loaded, seat, welcome, connection]);

  // The first result the page sees stays with its nicknames until the round starts over.
  useEffect(() => {
    setResult((shown) => shownResult(shown, reported, roster.current));
  }, [reported]);

  // A finished round closes the menu, so the results' focus and announcement reach the player.
  useEffect(() => {
    if (result !== null) setMenuOpen(false);
  }, [result]);

  // Focus follows the round, but only from where the player was: from the game (or nowhere) to the
  // results when it ends, and from the results back to the game when the host plays again.
  // An open menu holds focus, so the move waits until it has closed, and then one more frame: the
  // dialog hands focus back to where it was as it unmounts, and the results come after that.
  const hadResult = useRef(false);
  const menuWasOpen = useRef(false);
  useEffect(() => {
    if (menuOpen) menuWasOpen.current = true;
    const finished = result !== null;
    if (finished === hadResult.current || menuOpen) return undefined;
    hadResult.current = finished;
    const move = () => {
      const active = document.activeElement;
      const nowhere = active === null || active === document.body;
      if (finished && (nowhere || active === canvas.current)) heading.current?.focus();
      else if (!finished && (nowhere || results.current?.contains(active) === true)) canvas.current?.focus();
    };
    if (!menuWasOpen.current) {
      move();
      return undefined;
    }
    menuWasOpen.current = false;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(move);
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [result, menuOpen]);

  // The menu opens over the game field: focus is on it first, so it comes back to it when the
  // menu closes (from the button too), where the arrow keys play and Space does not reopen the menu.
  const openMenu = () => {
    canvas.current?.focus({ preventScroll: true });
    setMenuOpen(true);
  };

  const game = shownStatus(status, connected);
  const message = gameStatusMessage(loaded.phase === "ready" ? game : loaded.phase);
  const texts = loaded.phase === "ready" ? loaded.client.texts(locale) : null;
  const time = result === null ? null : formatDuration(result.timeMs, locale);
  const client = loaded.phase === "ready" ? loaded.client : null;
  const players = playerRows(members, props.hostId, props.you, (taken) => client?.seatColour?.(taken) ?? null);
  return (
    <section ref={frame} className="game" aria-labelledby="game-heading">
      <div className="game-header">
        <h2 id="game-heading">
          <FormattedMessage id="platform.game.heading" />
        </h2>
        <MenuButton onPress={openMenu} />
      </div>
      <GameMenu
        isOpen={menuOpen}
        onOpenChange={setMenuOpen}
        game={gameById(gameId)}
        players={players}
        isHost={props.isHost}
        connected={connected}
        onRestart={() => {
          setRestartAsked(true);
          props.onRestart();
        }}
        onLeave={props.onLeave}
      />
      <p role="status" className="room-status">
        {message !== null && <FormattedMessage id={message} />}
      </p>
      {/* A restart from the menu the server refused; the results show their own when they are up. */}
      <p role="alert" className="form-error">
        {restartAsked && props.error !== null && result === null && (
          <FormattedMessage id="platform.menu.restartFailed" />
        )}
      </p>
      {/* Mounted before the round ends, empty, so screen readers know the region before it speaks. */}
      <p role="status" className="visually-hidden" data-testid="results-announcement">
        {time !== null && <FormattedMessage id="platform.results.announce" values={{ time }} />}
      </p>
      <p role="status" className="room-status" data-testid="needs-players">
        {needsPlayers(members, props.minPlayers) && (
          <FormattedMessage id="platform.game.needsPlayers" values={{ min: props.minPlayers }} />
        )}
      </p>
      {result !== null && time !== null && (
        <Results
          result={result}
          time={time}
          seat={seat}
          valueLabel={texts?.resultValue ?? null}
          isHost={props.isHost}
          connected={connected}
          error={props.error}
          onRestart={props.onRestart}
          sectionRef={results}
          headingRef={heading}
        />
      )}
      {texts !== null && (
        <>
          <canvas
            ref={canvas}
            className="game-canvas"
            tabIndex={0}
            role="application"
            aria-label={texts.label}
            aria-describedby={helpId}
            data-status={game}
          />
          <p id={helpId} ref={help}>
            {texts.help} <FormattedMessage id="platform.game.focusHint" />
          </p>
        </>
      )}
    </section>
  );
}

/**
 * A finished round: its time, each player's nickname and the game's number for them (Hurtom: the
 * respawns), "Play again" for the host and the wait for the others, and why a restart failed.
 */
function Results(props: {
  readonly result: ShownResult;
  readonly time: string;
  readonly seat: number | null;
  readonly valueLabel: string | null;
  readonly isHost: boolean;
  /** False while the control channel reconnects: "Play again" waits for it. */
  readonly connected: boolean;
  readonly error: ErrorReason | null;
  readonly onRestart: () => void;
  readonly sectionRef: RefObject<HTMLElement | null>;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const { result, time, seat, valueLabel, isHost, connected, error, onRestart } = props;
  // One restart at a time: a second press waits for the answer, the new round or RESTART_WAIT_MS,
  // after which the restart counts as failed.
  const [pending, setPending] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    if (error !== null) setPending(false);
  }, [error]);
  useEffect(() => {
    if (!pending) return undefined;
    const timer = setTimeout(() => {
      setPending(false);
      setTimedOut(true);
    }, RESTART_WAIT_MS);
    return () => clearTimeout(timer);
  }, [pending]);
  const press = () => {
    if (pending || !connected) return;
    setPending(true);
    setTimedOut(false);
    onRestart();
  };
  return (
    <section ref={props.sectionRef} className="results" aria-labelledby="results-heading" data-testid="results">
      <h3 id="results-heading" ref={props.headingRef} tabIndex={-1}>
        <FormattedMessage id="platform.results.heading" />
      </h3>
      <p>
        <FormattedMessage id="platform.results.time" values={{ time }} />
      </p>
      <table className="results-table">
        <thead>
          <tr>
            <th scope="col">
              <FormattedMessage id="platform.results.player" />
            </th>
            {valueLabel !== null && <th scope="col">{valueLabel}</th>}
          </tr>
        </thead>
        <tbody>
          {result.players.map((p) => (
            <tr key={p.seat}>
              <th scope="row">
                {p.nickname === null ? (
                  <FormattedMessage id="platform.room.seat" values={{ number: p.seat + 1 }} />
                ) : (
                  <span translate="no">{p.nickname}</span>
                )}
              </th>
              {valueLabel !== null && <td>{p.value}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {joinedAfterFinish(result, seat) && (
        <p>
          <FormattedMessage id="platform.results.joinedAfter" />
        </p>
      )}
      {isHost ? (
        <>
          <Button className="button primary" isDisabled={!connected} onPress={press}>
            <FormattedMessage id="platform.results.playAgain" />
          </Button>
          <p role="alert" className="form-error">
            {(error !== null || timedOut) && <FormattedMessage id="platform.results.restartFailed" />}
          </p>
        </>
      ) : (
        <p>
          <FormattedMessage id="platform.results.waitForHost" />
        </p>
      )}
    </section>
  );
}
