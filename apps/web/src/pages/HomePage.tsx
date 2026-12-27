// The home page (GLOSSARY → home page): the site's title, the catalog of the games their
// manifests do not hide (#259; the full catalog is #41), and the way in by a room code. Each game
// has its own page (`/<locale>/games/<id>`) with its rules and "Create room". The old
// `?game=<id>` link still works: it opens that game's page, hidden games included (ADR-0011).
import { type FormEvent, useState } from "react";
import { Button, FieldError, Form, Input, Label, Text, TextField } from "react-aria-components";
import { FormattedMessage } from "react-intl";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import type { GameManifest } from "@pet-game/game-contract";
import { normalizeNickname, parseRoomCode } from "@pet-game/room-core";
import { useGameText } from "../game-text.ts";
import { CATALOG, gameById } from "../games.ts";
import { getIdentity, setNickname } from "../identity-store.ts";
import { DEFAULT_LOCALE } from "../locales.ts";
import { useTitle } from "../title.ts";
import { NicknameField } from "./NicknameField.tsx";

/**
 * One game of the catalog: its title (the link to its page), description and player count. While
 * the game's strings load, or if they cannot, the card still links to the page under a generic name.
 */
function GameCard({ game, locale }: { readonly game: GameManifest; readonly locale: string }) {
  const text = useGameText(game);
  if (text.status !== "ready") {
    return (
      <li className="game-card">
        <h3>
          <Link to={`/${locale}/games/${game.id}`}>
            <FormattedMessage id="platform.game.heading" />
          </Link>
        </h3>
        {text.status === "failed" && (
          <p role="alert" className="form-error">
            <FormattedMessage id="platform.game.loadFailed" />
          </p>
        )}
      </li>
    );
  }
  const { format } = text;
  return (
    <li className="game-card">
      <h3>
        <Link to={`/${locale}/games/${game.id}`}>{format(game.catalog.titleKey)}</Link>
      </h3>
      <p>{format(game.catalog.descriptionKey)}</p>
      <p className="muted">
        <FormattedMessage id="platform.catalog.players" values={{ min: game.players.min, max: game.players.max }} />
      </p>
    </li>
  );
}

export function HomePage() {
  useTitle("platform.home.title");
  const navigate = useNavigate();
  const locale = useParams().locale ?? DEFAULT_LOCALE;
  const [search] = useSearchParams();
  const [code, setCode] = useState("");
  const [codeInvalid, setCodeInvalid] = useState(false);
  // A browser that already has a nickname can change it here, before it joins; one that has none
  // is asked on the invite page (ADR-0017), so the form shows the code alone.
  const [nicknameKept] = useState(() => getIdentity().nickname !== null);
  const [nickname, setNicknameText] = useState(() => getIdentity().nickname ?? "");
  const [nicknameInvalid, setNicknameInvalid] = useState(false);

  const linked = gameById(search.get("game"));
  if (linked !== null) return <Navigate replace to={`/${locale}/games/${linked.id}`} />;

  const join = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = parseRoomCode(code);
    setCodeInvalid(parsed === null);
    if (parsed === null) {
      form.querySelector<HTMLInputElement>("input[name=code]")?.focus();
      return;
    }
    if (nicknameKept) {
      const name = normalizeNickname(nickname);
      setNicknameInvalid(name === null);
      if (name === null) {
        form.querySelector<HTMLInputElement>("input[name=nickname]")?.focus();
        return;
      }
      setNickname(name);
    }
    // The room page asks for a nickname first when this browser has none (ADR-0017).
    await navigate(`/${locale}/rooms/${parsed}`);
  };

  return (
    <>
      <h1>
        <FormattedMessage id="platform.home.title" />
      </h1>
      <p>
        <FormattedMessage id="platform.home.intro" />
      </p>
      <section className="catalog" aria-labelledby="games-heading">
        <h2 id="games-heading">
          <FormattedMessage id="platform.home.games" />
        </h2>
        <ul className="game-list">
          {CATALOG.map((game) => (
            <GameCard key={game.id} game={game} locale={locale} />
          ))}
        </ul>
      </section>
      <section className="play" aria-labelledby="join-heading">
        <h2 id="join-heading">
          <FormattedMessage id="platform.home.joinHeading" />
        </h2>
        <Form className="join-form" validationBehavior="aria" onSubmit={(event) => void join(event)}>
          {nicknameKept && (
            <NicknameField
              value={nickname}
              onChange={(value) => {
                setNicknameText(value);
                if (nicknameInvalid) setNicknameInvalid(normalizeNickname(value) === null);
              }}
              invalid={nicknameInvalid}
            />
          )}
          <TextField
            className="field"
            name="code"
            value={code}
            onChange={(value) => {
              setCode(value);
              if (codeInvalid) setCodeInvalid(parseRoomCode(value) === null);
            }}
            isInvalid={codeInvalid}
            autoComplete="off"
          >
            <Label>
              <FormattedMessage id="platform.play.code" />
            </Label>
            <Input className="code-input" maxLength={16} autoCapitalize="characters" spellCheck={false} />
            <Text slot="description">
              <FormattedMessage id="platform.play.codeHint" values={{ example: <span translate="no">K7M-Q4X</span> }} />
            </Text>
            <FieldError>
              <FormattedMessage id="platform.play.codeInvalid" />
            </FieldError>
          </TextField>
          <Button className="button" type="submit">
            <FormattedMessage id="platform.play.join" />
          </Button>
        </Form>
      </section>
    </>
  );
}
