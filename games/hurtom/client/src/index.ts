/**
 * Hurtom's client bundle (ADR-0007 → `games/<id>/client`), loaded lazily by the web shell once the
 * room is in game: the `sync-realtime` client over the platform's link, the keyboard, and the
 * smallest renderer (draw.ts; the PixiJS one is #75). The canvas mirrors what it shows, for tests
 * and debugging: `data-bodies` (each body in play: seat, position in pixels, nickname),
 * `data-level`, `data-result` (the core's `levelResult` once the level is finished, which #301's
 * results view reads) and `data-transport` (the game channel in use).
 */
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
import { VIEW, inputOf, sceneOf, texts } from "./view.ts";

function createPeerConnection(): PeerConnectionLike {
  return new RTCPeerConnection();
}

function mount(
  canvas: HTMLCanvasElement,
  link: RealtimeLink,
  onStatus: (status: GameClientStatus) => void,
): { stop(): void } {
  // The tick rate is part of the simVersion, so a room on another rate is on another simVersion.
  const mismatch = simVersionMismatch(hurtomGame.simVersion, link.simVersion);
  if (mismatch !== null || link.tickHz !== hurtomGame.tickHz) {
    onStatus(mismatch ?? "outdated");
    return { stop: () => {} };
  }
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;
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
      const level = levelOf(current);
      if (context !== null)
        drawScene(context, sceneOf(level, drawn.previous, current, drawn.alpha), link.seat, (seat) =>
          link.nicknameOf(seat),
        );
      canvas.dataset["level"] = current.levelId;
      canvas.dataset["bodies"] = JSON.stringify(
        current.seats.flatMap((s, seat) =>
          inPlay(s) ? [{ seat, x: toNumber(s.x), y: toNumber(s.y), nickname: link.nicknameOf(seat) }] : [],
        ),
      );
      const result = levelResult(current);
      canvas.dataset["result"] = result === null ? "" : JSON.stringify(result);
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
    },
  };
}

export const hurtomClient: RealtimeGameClient<HTMLCanvasElement> = {
  gameId: "hurtom",
  texts,
  mount,
};
