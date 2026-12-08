// The invite link's page, `/<locale>/join/<code>` (ADR-0017): asks for a nickname when this
// browser has none, then opens the lobby. With a nickname it goes straight to the lobby.
import { type FormEvent, useState } from "react";
import { Button, Form } from "react-aria-components";
import { FormattedMessage } from "react-intl";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { formatRoomCode, normalizeNickname, parseRoomCode } from "@pet-game/room-core";
import { setNickname, useIdentity } from "../identity-store.ts";
import { DEFAULT_LOCALE } from "../locales.ts";
import { useTitle } from "../title.ts";
import { NicknameField } from "./NicknameField.tsx";

export function JoinPage() {
  useTitle("platform.join.title");
  const params = useParams();
  const locale = params.locale ?? DEFAULT_LOCALE;
  const code = parseRoomCode(params["code"] ?? "");
  const identity = useIdentity();
  const navigate = useNavigate();
  const [nickname, setNicknameText] = useState("");
  const [invalid, setInvalid] = useState(false);

  if (code === null) {
    return (
      <>
        <h1>
          <FormattedMessage id="platform.join.title" />
        </h1>
        <p>
          <FormattedMessage id="platform.join.invalidLink" />
        </p>
        <p>
          <Link to={`/${locale}/`}>
            <FormattedMessage id="platform.notFound.home" />
          </Link>
        </p>
      </>
    );
  }
  if (identity.nickname !== null) return <Navigate replace to={`/${locale}/rooms/${code}`} />;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = normalizeNickname(nickname);
    setInvalid(name === null);
    if (name === null) {
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    setNickname(name);
    await navigate(`/${locale}/rooms/${code}`, { replace: true });
  };

  return (
    <>
      <h1>
        <FormattedMessage id="platform.join.title" />
      </h1>
      <p>
        <FormattedMessage
          id="platform.join.intro"
          values={{
            code: (
              <span translate="no" className="room-code">
                {formatRoomCode(code)}
              </span>
            ),
          }}
        />
      </p>
      <Form className="join-form" validationBehavior="aria" onSubmit={(event) => void submit(event)}>
        <NicknameField
          value={nickname}
          onChange={(value) => {
            setNicknameText(value);
            if (invalid) setInvalid(normalizeNickname(value) === null);
          }}
          invalid={invalid}
        />
        <Button className="button primary" type="submit">
          <FormattedMessage id="platform.join.submit" />
        </Button>
      </Form>
    </>
  );
}
