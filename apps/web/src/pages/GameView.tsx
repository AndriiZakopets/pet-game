// The game frame of a room in game (ADR-0017): loads the game's client lazily, gives it the
// room's game channel and a canvas, and shows the game's status around it. The canvas takes the
// keyboard when focused; the game's own strings name it and explain the controls. The game reads
// each seat's nickname from the member list as it is now, so a join or a leave needs no remount;
// the lobby's member list beside it names every seat in text. While the
// control channel reconnects the frame stays, frozen, so the player keeps their place and focus.
import { useEffect, useId, useRef, useState } from "react";
import { FormattedMessage } from "react-intl";
import type { MemberView } from "@pet-game/room-protocol";
import type { GameClientStatus, RealtimeGameClient, RealtimeLink } from "@pet-game/sync-realtime/client";
import { realtimeClientLoader } from "../games.ts";
import type { MessageId } from "../messages.ts";
import type { RoomConnection } from "../room/connection.ts";
import { nicknameInSeat } from "../room/seats.ts";
import type { RealtimeWelcome } from "../room/state.ts";

type Loaded =
  | { readonly phase: "loading" }
  | { readonly phase: "failed" }
  | { readonly phase: "ready"; readonly client: RealtimeGameClient<HTMLCanvasElement> };

const STATUS: Readonly<Record<GameClientStatus | "loading" | "failed", MessageId | null>> = {
  loading: "platform.game.loading",
  failed: "platform.game.loadFailed",
  syncing: "platform.game.syncing",
  playing: null,
  frozen: "platform.game.frozen",
  outdated: "platform.room.outdated",
};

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
}

export function GameView({ gameId, seat, members, welcome, connection, connected, locale }: GameViewProps) {
  const [loaded, setLoaded] = useState<Loaded>({ phase: "loading" });
  const [status, setStatus] = useState<GameClientStatus>("syncing");
  const canvas = useRef<HTMLCanvasElement>(null);
  const focused = useRef(false);
  const helpId = useId();
  const roster = useRef(members);
  roster.current = members;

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
      channelVersion: connection.protocol,
      nicknameOf: (taken) => nicknameInSeat(roster.current, taken),
    };
    const game = loaded.client.mount(surface, link, setStatus);
    // The game takes focus once, when it first appears; a later remount leaves focus alone.
    if (!focused.current) {
      focused.current = true;
      surface.focus();
    }
    return () => game.stop();
  }, [loaded, seat, welcome, connection]);

  const game: GameClientStatus = !connected && status !== "outdated" ? "frozen" : status;
  const shown = loaded.phase === "ready" ? game : loaded.phase;
  const message = STATUS[shown];
  const texts = loaded.phase === "ready" ? loaded.client.texts(locale) : null;
  return (
    <section className="game" aria-labelledby="game-heading">
      <h2 id="game-heading">
        <FormattedMessage id="platform.game.heading" />
      </h2>
      <p role="status" className="room-status">
        {message !== null && <FormattedMessage id={message} />}
      </p>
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
          <p id={helpId}>
            {texts.help} <FormattedMessage id="platform.game.focusHint" />
          </p>
        </>
      )}
    </section>
  );
}
