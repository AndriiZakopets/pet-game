/**
 * Hurtom's client bundle (ADR-0007 → `games/<id>/client`), loaded lazily by the web shell once the
 * room is in game: the `sync-realtime` client over the platform's link, the keyboard (`keys.ts`: held
 * keys are let go when the field loses focus), and the
 * smallest renderer (draw.ts; the PixiJS one is #75). Every frame it checks the canvas's shown size
 * and the device pixel ratio and, when either changed (a resize, a zoom, the window moved to
 * another screen), resizes the backing store to `backingSize`, so the picture stays sharp. The
 * canvas mirrors what it shows, for tests
 * and debugging: `data-bodies` (each body in play: seat, position in pixels, nickname),
 * `data-level`, `data-camera` (the shared camera's left edge in pixels, which the drawing scrolls
 * by), `data-result` and `data-transport` (the game channel in use). `data-result` is the
 * core's `levelResult` of the latest authoritative snapshot, never of the predicted state, so it
 * appears once the server has the level finished and does not flicker with mispredictions; it is
 * read from the snapshot as it stands, so a seat vacated after the completing tick changes its
 * players. The same result goes to the shell's results view (`onResult`, as a `RoundResult`) each
 * time it changes; the shell keeps the first one it sees until it clears (#301).
 */
import type { RoundResult } from "@pet-game/game-contract";
import { inPlay, levelResult, toNumber } from "@pet-game/hurtom-core";
import { hurtomGame, levelOf } from "@pet-game/hurtom-definition";
import {
  type GameClientStatus,
  type PeerConnectionLike,
  RealtimeClient,
  type RealtimeGameClient,
  type RealtimeLink,
  simVersionMismatch,
} from "@pet-game/sync-realtime/client";
import { LABEL_FONT, drawScene } from "./draw.ts";
import { KeyHold } from "./keys.ts";
import {
  LABEL_MAX_WIDTH,
  VIEW,
  backingSize,
  labelFitter,
  roundResultOf,
  sceneOf,
  seatColour,
  texts,
} from "./view.ts";

function createPeerConnection(): PeerConnectionLike {
  return new RTCPeerConnection();
}

function mount(
  canvas: HTMLCanvasElement,
  link: RealtimeLink,
  onStatus: (status: GameClientStatus) => void,
  onResult: (result: RoundResult | null) => void = () => {},
): { stop(): void } {
  // The tick rate is part of the simVersion, so a room on another rate is on another simVersion.
  const mismatch = simVersionMismatch(hurtomGame.simVersion, link.simVersion);
  if (mismatch !== null || link.tickHz !== hurtomGame.tickHz) {
    onStatus(mismatch ?? "outdated");
    return { stop: () => {} };
  }
  // The shell's frame sizes the canvas to its own aspect ratio; draw at the game's, without
  // stretching. `--game-aspect` lets the shell fit the field to the window's height too.
  const shellRatio = canvas.style.aspectRatio;
  const aspect = `${VIEW.width} / ${VIEW.height}`;
  canvas.style.aspectRatio = aspect;
  canvas.style.setProperty("--game-aspect", aspect);
  const context = canvas.getContext("2d");
  const resize = () => {
    const { width, height } = backingSize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  };
  // Measured once per nickname, with the font the labels are drawn in.
  const fit = labelFitter(LABEL_MAX_WIDTH, (text) => {
    if (context === null) return 0;
    context.font = LABEL_FONT;
    return context.measureText(text).width;
  });
  const client = new RealtimeClient({
    game: hurtomGame,
    config: link.config,
    channelVersion: link.channelVersion,
    simVersion: link.simVersion,
    seat: link.seat,
    sendReliable: (bytes) => link.sendReliable(bytes),
    sendSignal: (signal) => link.sendSignal(signal),
    ...(typeof RTCPeerConnection === "function" ? { createPeerConnection } : {}),
    now: () => performance.now(),
  });
  const offMessage = link.onMessage((bytes) => client.receive(bytes));
  const offSignal = link.onSignal((signal) => client.receiveSignal(signal));

  const keys = new KeyHold();
  const keyDown = (event: KeyboardEvent) => {
    // Not the game's key: the browser keeps it (Esc opens the shell's menu from here).
    if (keys.press(event)) event.preventDefault(); // arrows and Space would scroll the page
  };
  const keyUp = (event: KeyboardEvent) => keys.release(event.code);
  // Focus leaving the field (the menu opening, a click elsewhere, another window) lets go of every
  // key: their release would go elsewhere, and the character would keep walking.
  const release = () => keys.releaseAll();
  canvas.addEventListener("keydown", keyDown);
  canvas.addEventListener("keyup", keyUp);
  canvas.addEventListener("blur", release);

  let status: GameClientStatus | null = null;
  /** The round result last reported to the shell, as JSON; `null` before the first frame. */
  let reported: string | null = null;
  let frame = 0;
  const tick = () => {
    const drawn = client.frame(keys.inputs());
    const next: GameClientStatus = drawn === null ? "syncing" : client.status;
    if (next !== status) {
      status = next;
      onStatus(next);
    }
    canvas.dataset["transport"] = client.transport;
    if (drawn !== null) {
      const { current } = drawn;
      const scene = sceneOf(levelOf(current), drawn.previous, current, drawn.alpha);
      resize();
      if (context !== null) drawScene(context, scene, link.seat, (seat) => link.nicknameOf(seat), fit);
      canvas.dataset["level"] = current.levelId;
      canvas.dataset["camera"] = String(toNumber(current.camera.x));
      canvas.dataset["bodies"] = JSON.stringify(
        current.seats.flatMap((s, seat) =>
          inPlay(s) ? [{ seat, x: toNumber(s.x), y: toNumber(s.y), nickname: link.nicknameOf(seat) }] : [],
        ),
      );
      const latest = client.latest;
      const result = latest === null ? null : levelResult(latest.state);
      canvas.dataset["result"] = result === null ? "" : JSON.stringify(result);
      const round = latest === null ? null : roundResultOf(latest.state);
      const key = JSON.stringify(round);
      if (key !== reported) {
        reported = key;
        onResult(round);
      }
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  return {
    stop() {
      cancelAnimationFrame(frame);
      canvas.removeEventListener("keydown", keyDown);
      canvas.removeEventListener("keyup", keyUp);
      canvas.removeEventListener("blur", release);
      offMessage();
      offSignal();
      client.stop();
      canvas.style.aspectRatio = shellRatio;
      canvas.style.removeProperty("--game-aspect");
    },
  };
}

export const hurtomClient: RealtimeGameClient<HTMLCanvasElement> = {
  gameId: "hurtom",
  texts,
  seatColour,
  mount,
};
