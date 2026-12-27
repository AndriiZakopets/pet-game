// The lobby, `/<locale>/rooms/<code>` (ADR-0017: the room page is the lobby): the room code, the
// invite link, every member with their seat number (the number the game draws), host, you,
// spectator and away in text, and announcements of
// changes in a live region (accessibility.md rule 6). The connection outlives a language switch:
// the route element stays mounted while the locale segment changes (i18n.md rule 5).
import { type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "react-aria-components";
import { FormattedMessage } from "react-intl";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import type { ErrorReason, MemberView, RoomView } from "@pet-game/room-protocol";
import { type RoomCode, formatRoomCode, parseRoomCode } from "@pet-game/room-core";
import { useIdentity } from "../identity-store.ts";
import { DEFAULT_LOCALE } from "../locales.ts";
import type { MessageId } from "../messages.ts";
import { type Announcement, announcements } from "../room/announce.ts";
import { gameById } from "../games.ts";
import { announcedSeconds, elapsedSeconds, startLabel } from "../room/starting.ts";
import { type RoomConnection, useRoomConnection } from "../room/connection.ts";
import type { Failure, RealtimeWelcome, RoomState } from "../room/state.ts";
import { useTitle } from "../title.ts";
import { GameView } from "./GameView.tsx";

const FAILURES: Readonly<Record<Failure, MessageId>> = {
  "room-not-found": "platform.room.notFound",
  "rate-limited": "platform.play.rateLimited",
  unreachable: "platform.play.unreachable",
  "protocol-unsupported": "platform.room.outdated",
  "invalid-message": "platform.room.failed",
  "invalid-nickname": "platform.room.failed",
  "identity-mismatch": "platform.room.failed",
  "not-a-member": "platform.room.failed",
  "not-host": "platform.room.failed",
  "invalid-target": "platform.room.failed",
  "invalid-state": "platform.room.failed",
  "not-enough-players": "platform.room.notEnoughPlayers",
  "start-failed": "platform.room.startFailed",
};

const REMOVED: Readonly<Record<"left" | "kicked" | "replaced" | "closed", MessageId>> = {
  left: "platform.room.left",
  kicked: "platform.room.kicked",
  replaced: "platform.room.replaced",
  closed: "platform.room.closed",
};

const ANNOUNCEMENTS: Readonly<Record<Announcement["kind"], MessageId>> = {
  joined: "platform.room.memberJoined",
  left: "platform.room.memberLeft",
  wentAway: "platform.room.memberAway",
  cameBack: "platform.room.memberBack",
  newHost: "platform.room.newHost",
};

export function RoomPage() {
  useTitle("platform.room.documentTitle");
  const params = useParams();
  const locale = params.locale ?? DEFAULT_LOCALE;
  const code = parseRoomCode(params["code"] ?? "");
  const identity = useIdentity();
  if (code === null) return <RoomMessage id="platform.room.notFound" locale={locale} />;
  if (identity.nickname === null) return <Navigate replace to={`/${locale}/join/${code}`} />;
  return <Lobby code={code} locale={locale} />;
}

function Lobby({ code, locale }: { readonly code: RoomCode; readonly locale: string }) {
  const identity = useIdentity();
  const navigate = useNavigate();
  const { state, leave, startGame, cancelStart, connection } = useRoomConnection(code, identity);
  const room = state.phase === "joined" || state.phase === "reconnecting" ? state.room : null;
  const you = state.phase === "joined" || state.phase === "reconnecting" ? state.you : null;

  return (
    <>
      <h1>
        <FormattedMessage
          id="platform.room.title"
          values={{
            code: (
              <span translate="no" className="room-code">
                {formatRoomCode(code)}
              </span>
            ),
          }}
        />
      </h1>
      <Status state={state} />
      <Announcer room={room} you={you} />
      {(state.phase === "failed" || state.phase === "removed") && (
        <p>
          <Link to={`/${locale}/`}>
            <FormattedMessage id="platform.notFound.home" />
          </Link>
        </p>
      )}
      {room !== null && you !== null && (
        <>
          <Start
            room={room}
            you={you}
            error={state.phase === "joined" ? state.error : null}
            onStart={startGame}
            onCancel={cancelStart}
          />
          {(state.phase === "joined" || state.phase === "reconnecting") &&
            state.realtime !== null &&
            connection !== null && (
              <InGame
                room={room}
                you={you}
                welcome={state.realtime}
                connection={connection}
                connected={state.phase === "joined"}
                error={state.phase === "joined" ? state.error : null}
                locale={locale}
                onLeave={() => {
                  leave();
                  void navigate(`/${locale}/games/${room.gameId}`);
                }}
              />
            )}
          <Invite code={code} locale={locale} />
          <Members room={room} you={you} />
          <Button
            className="button"
            onPress={() => {
              leave();
              void navigate(`/${locale}/`);
            }}
          >
            <FormattedMessage id="platform.room.leave" />
          </Button>
        </>
      )}
    </>
  );
}

/**
 * Lobby → Starting: the host's Start button, the guests' wait, the progress while the game server
 * gets ready (with the host's Cancel), and why a start failed, with "Try again" for the host.
 */
function Start(props: {
  readonly room: RoomView;
  readonly you: string;
  readonly error: ErrorReason | null;
  readonly onStart: () => void;
  readonly onCancel: () => void;
}) {
  const { room, you, error, onStart, onCancel } = props;
  const section = useRef<HTMLElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const wait = useRef<HTMLParagraphElement>(null);
  const wasStarting = useRef(false);
  const starting = room.status === "starting";
  const isHost = room.hostId === you;
  const elapsed = useElapsedSeconds(starting);
  // A start that ended back in Lobby, until the next one: guests hear it in the live region (the
  // host hears the alert, or cancelled it themselves).
  const [ended, setEnded] = useState(false);
  // The Start button goes away while the room starts: focus moves to the progress, and when the
  // start ends in Lobby (failed or cancelled) back to the button, or for a guest to the wait text,
  // but only when it was in this section (or nowhere) before.
  useEffect(() => {
    const justEnded = wasStarting.current && !starting;
    wasStarting.current = starting;
    if (starting) setEnded(false);
    else if (justEnded) setEnded(true);
    const active = document.activeElement;
    if (active !== null && active !== document.body && !section.current?.contains(active)) return;
    if (starting) status.current?.focus();
    else if (justEnded || error !== null) (button.current ?? wait.current)?.focus();
  }, [starting, error]);
  const game = gameById(room.gameId);
  if (game?.hosting.pool !== "realtime" || room.status === "inGame") return null;
  const problem = error === null ? null : FAILURES[error];
  const announced = announcedSeconds(elapsed);
  return (
    <section ref={section} className="start" aria-labelledby="start-heading">
      <h2 id="start-heading" className="visually-hidden">
        <FormattedMessage id="platform.room.start" />
      </h2>
      {starting ? (
        <StartingProgress statusRef={status} elapsed={elapsed} isHost={isHost} onCancel={onCancel} />
      ) : isHost ? (
        <Button ref={button} className="button primary" onPress={onStart}>
          <FormattedMessage id={startLabel(error)} />
        </Button>
      ) : (
        <p ref={wait} tabIndex={-1}>
          <FormattedMessage id="platform.room.waitForHost" />
        </p>
      )}
      {/*
       * Mounted in Lobby too, empty, so screen readers know the region before it speaks: the
       * progress at the start and every ANNOUNCE_EVERY_S seconds (accessibility.md rule 6), and for
       * a guest the return to Lobby.
       */}
      <p role="status" className="visually-hidden" data-testid="starting-announcement">
        {starting ? (
          announced === 0 ? (
            <FormattedMessage id="platform.room.starting" />
          ) : (
            <FormattedMessage id="platform.room.startingElapsed" values={{ seconds: announced }} />
          )
        ) : (
          ended && !isHost && <FormattedMessage id="platform.room.startEnded" />
        )}
      </p>
      <p role="alert" className="form-error">
        {problem !== null && <FormattedMessage id={problem} />}
      </p>
    </section>
  );
}

/** Whole seconds since `running` last turned on, by this page's clock; 0 while it is off. */
function useElapsedSeconds(running: boolean): number {
  const [clock, setClock] = useState<{ readonly since: number; readonly now: number } | null>(null);
  useEffect(() => {
    if (!running) {
      setClock(null);
      return undefined;
    }
    const since = Date.now();
    setClock({ since, now: since });
    const timer = setInterval(() => setClock({ since, now: Date.now() }), 1_000);
    return () => clearInterval(timer);
  }, [running]);
  return clock === null ? 0 : elapsedSeconds(clock.since, clock.now);
}

/**
 * "Preparing the game server… N seconds", counted from when this page saw the room start (the
 * server owns the timeout), updated every second, and the host's Cancel.
 */
function StartingProgress(props: {
  readonly statusRef: RefObject<HTMLParagraphElement | null>;
  readonly elapsed: number;
  readonly isHost: boolean;
  readonly onCancel: () => void;
}) {
  const { statusRef, elapsed, isHost, onCancel } = props;
  return (
    <>
      <p ref={statusRef} className="room-status" tabIndex={-1} data-testid="starting-progress">
        <FormattedMessage id="platform.room.startingElapsed" values={{ seconds: elapsed }} />
      </p>
      {isHost && (
        <Button className="button" onPress={onCancel}>
          <FormattedMessage id="platform.room.cancelStart" />
        </Button>
      )}
    </>
  );
}

function InGame(props: {
  readonly room: RoomView;
  readonly you: string;
  readonly welcome: RealtimeWelcome;
  readonly connection: RoomConnection;
  readonly connected: boolean;
  readonly error: ErrorReason | null;
  readonly locale: string;
  readonly onLeave: () => void;
}) {
  const { room, you, welcome, connection, connected, error, locale } = props;
  const seat = room.members.find((m) => m.playerId === you)?.seat ?? null;
  return (
    <GameView
      gameId={room.gameId}
      seat={seat}
      members={room.members}
      welcome={welcome}
      connection={connection}
      connected={connected}
      locale={locale}
      isHost={room.hostId === you}
      hostId={room.hostId}
      you={you}
      error={error}
      onRestart={() => connection.restartGame()}
      onLeave={props.onLeave}
      minPlayers={gameById(room.gameId)?.players.min ?? 1}
    />
  );
}

/** Connection state and final outcomes. Errors go to an alert, progress to a status region. */
function Status({ state }: { readonly state: RoomState }) {
  const progress: MessageId | null =
    state.phase === "connecting"
      ? "platform.room.connecting"
      : state.phase === "reconnecting"
        ? "platform.room.reconnecting"
        : null;
  const problem: MessageId | null =
    state.phase === "failed" ? FAILURES[state.reason] : state.phase === "removed" ? REMOVED[state.reason] : null;
  return (
    <>
      <p role="status" className="room-status">
        {progress !== null && <FormattedMessage id={progress} />}
      </p>
      <p role="alert" className="form-error">
        {problem !== null && <FormattedMessage id={problem} />}
      </p>
    </>
  );
}

/** Announces joins, leaves, away, back and a new host; keeps the latest line in a live region. */
function Announcer({ room, you }: { readonly room: RoomView | null; readonly you: string | null }) {
  const previous = useRef<RoomView | null>(null);
  const [latest, setLatest] = useState<{ readonly items: Announcement[]; readonly key: number }>({ items: [], key: 0 });
  useEffect(() => {
    if (room === null || you === null) return;
    const found = announcements(previous.current, room, you);
    previous.current = room;
    if (found.length > 0) setLatest((l) => ({ items: found, key: l.key + 1 }));
  }, [room, you]);
  return (
    <div className="visually-hidden" aria-live="polite" data-testid="announcements">
      {latest.items.map((a, i) => (
        <p key={`${latest.key}-${i}`}>
          <FormattedMessage id={ANNOUNCEMENTS[a.kind]} values={{ name: <span translate="no">{a.nickname}</span> }} />
        </p>
      ))}
    </div>
  );
}

function Invite({ code, locale }: { readonly code: RoomCode; readonly locale: string }) {
  const link = `${window.location.origin}/${locale}/join/${code}`;
  const [copied, setCopied] = useState<MessageId | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("platform.room.copied");
    } catch {
      setCopied("platform.room.copyFailed");
    }
  };
  return (
    <section className="invite" aria-labelledby="invite-heading">
      <h2 id="invite-heading">
        <FormattedMessage id="platform.room.inviteHeading" />
      </h2>
      <p className="invite-link">
        <span id="invite-label">
          <FormattedMessage id="platform.room.inviteLink" />
        </span>{" "}
        <a href={link} aria-labelledby="invite-label invite-url" id="invite-url" translate="no">
          {link}
        </a>
      </p>
      <Button className="button" onPress={() => void copy()}>
        <FormattedMessage id="platform.room.copyLink" />
      </Button>
      <p role="status" className="room-status">
        {copied !== null && <FormattedMessage id={copied} />}
      </p>
    </section>
  );
}

function Members({ room, you }: { readonly room: RoomView; readonly you: string }) {
  const seated = room.members.filter((m) => m.seat !== null).length;
  return (
    <section className="members" aria-labelledby="members-heading">
      <h2 id="members-heading">
        <FormattedMessage id="platform.room.members" />
      </h2>
      <p>
        <FormattedMessage id="platform.room.seats" values={{ taken: seated, max: room.maxPlayers }} />
      </p>
      <ul className="member-list">
        {room.members.map((m) => (
          <MemberItem key={m.playerId} member={m} isHost={m.playerId === room.hostId} isYou={m.playerId === you} />
        ))}
      </ul>
    </section>
  );
}

function MemberItem(props: { readonly member: MemberView; readonly isHost: boolean; readonly isYou: boolean }) {
  const { member, isHost, isYou } = props;
  const tags: MessageId[] = [];
  if (isYou) tags.push("platform.room.you");
  if (isHost) tags.push("platform.room.host");
  if (member.seat === null) tags.push("platform.room.spectator");
  if (!member.connected) tags.push("platform.room.away");
  return (
    <li className={member.connected ? "member" : "member away"}>
      <span className="nickname" translate="no">
        {member.nickname}
      </span>
      {member.seat !== null && (
        <span className="tag seat">
          <FormattedMessage id="platform.room.seat" values={{ number: member.seat + 1 }} />
        </span>
      )}
      {tags.map((id) => (
        <span key={id} className="tag">
          <FormattedMessage id={id} />
        </span>
      ))}
    </li>
  );
}

function RoomMessage({ id, locale }: { readonly id: MessageId; readonly locale: string }) {
  return (
    <>
      <h1>
        <FormattedMessage id="platform.room.documentTitle" />
      </h1>
      <p role="alert">
        <FormattedMessage id={id} />
      </p>
      <p>
        <Link to={`/${locale}/`}>
          <FormattedMessage id="platform.notFound.home" />
        </Link>
      </p>
    </>
  );
}
