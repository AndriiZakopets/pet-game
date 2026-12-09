// The home page (GLOSSARY → home page): for now the site's title and the way into a room —
// a nickname, "Create room", and the room code box. The catalog (#41) comes in Phase C.
import { type FormEvent, useRef, useState } from "react";
import { Button, FieldError, Form, Input, Label, Text, TextField } from "react-aria-components";
import { FormattedMessage } from "react-intl";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { normalizeNickname, parseRoomCode } from "@pet-game/room-core";
import { getIdentity, setNickname } from "../identity-store.ts";
import { DEFAULT_GAME, gameById } from "../games.ts";
import { DEFAULT_LOCALE } from "../locales.ts";
import type { MessageId } from "../messages.ts";
import { createRoom } from "../room/api.ts";
import { useTitle } from "../title.ts";
import { NicknameField } from "./NicknameField.tsx";

const CREATE_ERRORS = {
  "rate-limited": "platform.play.rateLimited",
  unreachable: "platform.play.unreachable",
  failed: "platform.play.createFailed",
} as const satisfies Record<string, MessageId>;

export function HomePage() {
  useTitle("platform.home.title");
  const navigate = useNavigate();
  const locale = useParams().locale ?? DEFAULT_LOCALE;
  // Until the catalog (#41), `?game=<id>` picks a hidden game such as `probe-realtime` (ADR-0011).
  const [search] = useSearchParams();
  const game = gameById(search.get("game")) ?? DEFAULT_GAME;
  const [nickname, setNicknameText] = useState(() => getIdentity().nickname ?? "");
  const [nicknameInvalid, setNicknameInvalid] = useState(false);
  const [code, setCode] = useState("");
  const [codeInvalid, setCodeInvalid] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<MessageId | null>(null);
  const nicknameRef = useRef<HTMLDivElement>(null);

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
    setCreating(false);
    if (result.ok) await navigate(`/${locale}/rooms/${result.code}`);
    else setCreateError(CREATE_ERRORS[result.reason]);
  };

  const join = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseRoomCode(code);
    setCodeInvalid(parsed === null);
    if (parsed === null) {
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    if (!takeNickname()) return;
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
        <Form className="join-form" validationBehavior="aria" onSubmit={(event) => void join(event)}>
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
