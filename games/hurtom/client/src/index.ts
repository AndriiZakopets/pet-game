/**
 * Hurtom's client bundle (ADR-0007 → `games/<id>/client`), loaded lazily by the web shell once the
 * room is in game: the `sync-realtime` client over the platform's link, the keyboard, and the
 * smallest renderer (draw.ts; the PixiJS one is #75). The canvas mirrors what it shows, for tests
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
import { drawScene } from "./draw.ts";
import { VIEW, inputOf, roundResultOf, sceneOf, texts } from "./view.ts";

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
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;
  // The shell's frame sizes the canvas to its own aspect ratio; draw at the game's, without stretching.
  const shellRatio = canvas.style.aspectRatio;
  canvas.style.aspectRatio = `${VIEW.width} / ${VIEW.height}`;
  const context = canvas.getContext("2d");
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

  const held = new Map<string, number>();
  const inputs = () => [...held.values()].reduce((bits, bit) => bits | bit, 0);
  const keyDown = (event: KeyboardEvent) => {
    const bit = inputOf(event);
    if (bit === 0) return; // not the game's key: the browser keeps it
    event.preventDefault(); // arrows and Space would scroll the page
    held.set(event.code, bit);
  };
  const keyUp = (event: KeyboardEvent) => {
    held.delete(event.code);
  };
  const release = () => held.clear();
  canvas.addEventListener("keydown", keyDown);
  canvas.addEventListener("keyup", keyUp);
  canvas.addEventListener("blur", release);

  let status: GameClientStatus | null = null;
  /** The round result last reported to the shell, as JSON; `null` before the first frame. */
  let reported: string | null = null;
  let frame = 0;
  const tick = () => {
    const drawn = client.frame(inputs());
    const next: GameClientStatus = drawn === null ? "syncing" : client.status;
    if (next !== status) {
      status = next;
      onStatus(next);
    }
    canvas.dataset["transport"] = client.transport;
    if (drawn !== null) {
      const { current } = drawn;
      const scene = sceneOf(levelOf(current), drawn.previous, current, drawn.alpha);
      if (context !== null) drawScene(context, scene, link.seat, (seat) => link.nicknameOf(seat));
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
    },
  };
}

export const hurtomClient: RealtimeGameClient<HTMLCanvasElement> = {
  gameId: "hurtom",
  texts,
  mount,
};
