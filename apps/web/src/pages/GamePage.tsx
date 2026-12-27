// A game's own page, `/<locale>/games/<id>` (#259): its name, what it is, how to play and the
// controls, and the way into a room of it: a nickname and "Create room". Every text of the game
// comes from its manifest's catalogs; the page knows no game by name. A hidden game has a page
// too, which the home page does not link (ADR-0011).
import { useEffect, useRef, useState } from "react";
import { Button } from "react-aria-components";
import { FormattedMessage, useIntl } from "react-intl";
import { Link, useNavigate, useParams } from "react-router";
import type { GameManifest } from "@pet-game/game-contract";
import { normalizeNickname } from "@pet-game/room-core";
import { type GameFormat, useGameText } from "../game-text.ts";
import { gameById } from "../games.ts";
import { getIdentity, setNickname } from "../identity-store.ts";
import { DEFAULT_LOCALE } from "../locales.ts";
import type { MessageId } from "../messages.ts";
import { createRoom } from "../room/api.ts";
import { useDocumentTitle } from "../title.ts";
import { NicknameField } from "./NicknameField.tsx";
import { NotFoundPage } from "./NotFoundPage.tsx";

const CREATE_ERRORS = {
  "rate-limited": "platform.play.rateLimited",
  unreachable: "platform.play.unreachable",
  failed: "platform.play.createFailed",
} as const satisfies Record<string, MessageId>;

export function GamePage() {
  const game = gameById(useParams().gameId ?? null);
  return game === null ? <NotFoundPage /> : <GameDetails game={game} />;
}

function GameDetails({ game }: { readonly game: GameManifest }) {
  const text = useGameText(game);
  const locale = useParams().locale ?? DEFAULT_LOCALE;
  const navigate = useNavigate();
  const [nickname, setNicknameText] = useState(() => getIdentity().nickname ?? "");
  const [nicknameInvalid, setNicknameInvalid] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<MessageId | null>(null);
  const nicknameRef = useRef<HTMLDivElement>(null);
  // A room made after the player left the page is not theirs to enter.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The tab's title is the game's once its strings are in.
  const platform = useIntl();
  useDocumentTitle(
    text.status === "ready"
      ? text.format(game.catalog.titleKey)
      : platform.formatMessage({ id: "platform.home.title" }),
  );

  /** Saves a valid nickname, or marks the field and moves focus to it. */
  const takeNickname = (): boolean => {
    const name = normalizeNickname(nickname);
    setNicknameInvalid(name === null);
    if (name === null) {
      nicknameRef.current?.querySelector("input")?.focus();
      return false;
    }
    setNickname(name);
    return true;
  };

  const create = async () => {
    if (creating) return;
    setCreateError(null);
    if (!takeNickname()) return;
    setCreating(true);
    const result = await createRoom(game.id);
    if (!mounted.current) return;
    setCreating(false);
    if (result.ok) await navigate(`/${locale}/rooms/${result.code}`);
    else setCreateError(CREATE_ERRORS[result.reason]);
  };

  return (
    <>
      <p>
        <Link to={`/${locale}/`}>
          <FormattedMessage id="platform.gamePage.back" />
        </Link>
      </p>
      {text.status === "ready" ? (
        <GameInfo game={game} format={text.format} />
      ) : (
        <>
          <h1>
            <FormattedMessage id="platform.game.heading" />
          </h1>
          {text.status === "failed" ? (
            <p role="alert" className="form-error">
              <FormattedMessage id="platform.game.loadFailed" />
            </p>
          ) : (
            <p role="status">
              <FormattedMessage id="platform.game.loading" />
            </p>
          )}
        </>
      )}
      <section className="play" aria-labelledby="play-heading">
        <h2 id="play-heading">
          <FormattedMessage id="platform.play.heading" />
        </h2>
        <div ref={nicknameRef}>
          <NicknameField
            value={nickname}
            onChange={(value) => {
              setNicknameText(value);
              if (nicknameInvalid) setNicknameInvalid(normalizeNickname(value) === null);
            }}
            invalid={nicknameInvalid}
          />
        </div>
        <div className="actions">
          {/* Not `isPending`: React Aria announces that through the button's label, and after the
              page moves to the room the label is gone, leaving an empty announcement (axe:
              role-img-alt). The status region below says it instead. */}
          <Button className="button primary" aria-disabled={creating} onPress={() => void create()}>
            <FormattedMessage id="platform.play.create" />
          </Button>
        </div>
        <p role="status" className="room-status">
          {creating && <FormattedMessage id="platform.play.creating" />}
        </p>
        <div role="alert" className="form-error">
          {createError !== null && <FormattedMessage id={createError} />}
        </div>
      </section>
    </>
  );
}

/** The game's name, description, player count, how to play and controls, in the game's own words. */
function GameInfo({ game, format }: { readonly game: GameManifest; readonly format: GameFormat }) {
  const { catalog } = game;
  const lines = (keys: readonly string[] | undefined) => (keys ?? []).map((id) => <li key={id}>{format(id)}</li>);
  return (
    <>
      <h1>{format(catalog.titleKey)}</h1>
      <p>{format(catalog.descriptionKey)}</p>
      <p className="muted">
        <FormattedMessage id="platform.catalog.players" values={{ min: game.players.min, max: game.players.max }} />
      </p>
      {catalog.howToPlayKeys !== undefined && catalog.howToPlayKeys.length > 0 && (
        <section aria-labelledby="how-to-heading">
          <h2 id="how-to-heading">
            <FormattedMessage id="platform.gamePage.howTo" />
          </h2>
          <ul>{lines(catalog.howToPlayKeys)}</ul>
        </section>
      )}
      {catalog.controlsKeys !== undefined && catalog.controlsKeys.length > 0 && (
        <section aria-labelledby="controls-heading">
          <h2 id="controls-heading">
            <FormattedMessage id="platform.gamePage.controls" />
          </h2>
          <ul>{lines(catalog.controlsKeys)}</ul>
        </section>
      )}
    </>
  );
}
