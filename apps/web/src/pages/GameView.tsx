// The game frame of a room in game (ADR-0017): loads the game's client lazily, gives it the
// room's game channel and a canvas, and shows the game's status around it. The canvas takes the
// keyboard when focused; the game's own strings name it and explain the controls.
import { useEffect, useId, useRef, useState } from "react";
import { FormattedMessage } from "react-intl";
import type { GameClientStatus, RealtimeGameClient, RealtimeLink } from "@pet-game/game-contract";
import { realtimeClientLoader } from "../games.ts";
import type { MessageId } from "../messages.ts";
import type { RoomConnection } from "../room/connection.ts";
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
  readonly welcome: RealtimeWelcome;
  readonly connection: RoomConnection;
  readonly locale: string;
}

export function GameView({ gameId, seat, welcome, connection, locale }: GameViewProps) {
  const [loaded, setLoaded] = useState<Loaded>({ phase: "loading" });
  const [status, setStatus] = useState<GameClientStatus>("syncing");
  const canvas = useRef<HTMLCanvasElement>(null);
  const helpId = useId();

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
    const link: RealtimeLink = { seat, ...welcome, ...connection.game };
    const game = loaded.client.mount(surface, link, setStatus);
    surface.focus();
    return () => game.stop();
  }, [loaded, seat, welcome, connection]);

  const shown = loaded.phase === "ready" ? status : loaded.phase;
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
            data-status={status}
          />
          <p id={helpId}>
            {texts.help} <FormattedMessage id="platform.game.focusHint" />
          </p>
        </>
      )}
    </section>
  );
}
