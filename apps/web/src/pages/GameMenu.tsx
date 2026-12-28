// The in-game menu (#262), platform UI over any game: a dialog with Resume, Restart the level (the
// host only), Leave the room, the player list with each seat's colour and the game's controls.
// It is a modal dialog, so focus stays inside while it is open and goes back to where it was when
// it closes, and Esc or a click outside closes it. The game keeps running for the others
// meanwhile: opening it pauses nothing, and the field blurring lets go of the keys held
// (games/hurtom/client/src/keys.ts), so nobody's character walks on by itself.
import { type ReactNode, useEffect, useRef } from "react";
import { Button, Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { FormattedMessage } from "react-intl";
import type { GameManifest } from "@pet-game/game-contract";
import { type GameFormat, useGameText } from "../game-text.ts";
import type { MessageId } from "../messages.ts";
import { type PlayerRow, isMenuKey, menuItems } from "../room/menu.ts";

export interface GameMenuProps {
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The game the room plays: its controls are listed. `null` when the shell does not know it. */
  readonly game: GameManifest | null;
  readonly players: readonly PlayerRow[];
  readonly isHost: boolean;
  /** False while the control channel reconnects: Restart waits for it. */
  readonly connected: boolean;
  /** The host's restart: the room protocol's `restart`. */
  readonly onRestart: () => void;
  /** Leaves the room and goes back to the game's page. */
  readonly onLeave: () => void;
}

/** The "Menu" button that opens the dialog; Esc in the game frame does the same. */
export function MenuButton(props: { readonly onPress: () => void }) {
  return (
    <Button className="button" aria-keyshortcuts="Escape" onPress={props.onPress}>
      <FormattedMessage id="platform.menu.open" />
    </Button>
  );
}

export function GameMenu(props: GameMenuProps) {
  const { isOpen, onOpenChange, game, players, isHost, connected, onRestart, onLeave } = props;
  const close = () => onOpenChange(false);
  const items = menuItems(isHost);
  return (
    // Esc closes it through `EscapeCloses` below, which ignores a held key's auto-repeat.
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable
      isKeyboardDismissDisabled
      className="menu-overlay"
    >
      <Modal className="menu-modal">
        <Dialog className="menu" aria-labelledby="menu-heading">
          <EscapeCloses onClose={close}>
            <Heading slot="title" id="menu-heading" className="menu-heading">
              <FormattedMessage id="platform.menu.title" />
            </Heading>
            <p className="muted">
              <FormattedMessage id="platform.menu.keepsRunning" />
            </p>
            <div className="menu-actions">
              {items.includes("resume") && (
                <Button className="button primary" autoFocus onPress={close}>
                  <FormattedMessage id="platform.menu.resume" />
                </Button>
              )}
              {items.includes("restart") && (
                <Button
                  className="button"
                  isDisabled={!connected}
                  onPress={() => {
                    onRestart();
                    close();
                  }}
                >
                  <FormattedMessage id="platform.menu.restart" />
                </Button>
              )}
              {items.includes("leave") && (
                <Button className="button" onPress={onLeave}>
                  <FormattedMessage id="platform.menu.leave" />
                </Button>
              )}
            </div>
            <section aria-labelledby="menu-players-heading">
              <h3 id="menu-players-heading">
                <FormattedMessage id="platform.menu.players" />
              </h3>
              <PlayerList players={players} />
            </section>
            <section aria-labelledby="menu-controls-heading">
              <h3 id="menu-controls-heading">
                <FormattedMessage id="platform.menu.controls" />
              </h3>
              <ul className="menu-controls">
                {game !== null && <GameControls game={game} />}
                <li>
                  <FormattedMessage id="platform.menu.menuKey" />
                </li>
              </ul>
            </section>
          </EscapeCloses>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

/**
 * Closes the menu on Esc pressed inside it, once per press: the dialog's own Esc handling is off
 * (`isKeyboardDismissDisabled`) because it would also act on a held key's auto-repeat.
 */
function EscapeCloses({ onClose, children }: { readonly onClose: () => void; readonly children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = box.current;
    if (element === null) return () => {};
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isMenuKey(event)) return;
      event.preventDefault();
      onClose();
    };
    element.addEventListener("keydown", onKeyDown);
    return () => element.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return <div ref={box}>{children}</div>;
}

/** The game's own controls lines (its manifest's `controlsKeys`), in the page's locale. */
function GameControls({ game }: { readonly game: GameManifest }) {
  const text = useGameText(game);
  const keys = game.catalog.controlsKeys ?? [];
  if (text.status !== "ready") return null;
  return <Lines keys={keys} format={text.format} />;
}

function Lines({ keys, format }: { readonly keys: readonly string[]; readonly format: GameFormat }) {
  return keys.map((id) => <li key={id}>{format(id)}</li>);
}

/** Every member: the seat's colour and number, the nickname, and you, host, spectator and away in text. */
function PlayerList({ players }: { readonly players: readonly PlayerRow[] }) {
  return (
    <ul className="member-list">
      {players.map((p) => {
        const tags: MessageId[] = [];
        if (p.isYou) tags.push("platform.room.you");
        if (p.isHost) tags.push("platform.room.host");
        if (p.seat === null) tags.push("platform.room.spectator");
        if (!p.connected) tags.push("platform.room.away");
        return (
          <li key={p.playerId} className={p.connected ? "member" : "member away"}>
            {/* The colour is decorative: the seat's number and the nickname say who it is. */}
            {p.colour !== null && <span className="seat-colour" aria-hidden="true" style={{ background: p.colour }} />}
            <span className="nickname" translate="no">
              {p.nickname}
            </span>
            {p.seat !== null && (
              <span className="tag seat">
                <FormattedMessage id="platform.room.seat" values={{ number: p.seat + 1 }} />
              </span>
            )}
            {tags.map((id) => (
              <span key={id} className="tag">
                <FormattedMessage id={id} />
              </span>
            ))}
          </li>
        );
      })}
    </ul>
  );
}
