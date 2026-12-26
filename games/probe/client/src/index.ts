/**
 * `probe-realtime`'s client bundle (ADR-0007 → `games/<id>/client`), loaded lazily by the web
 * shell once the room is in game: the `sync-realtime` client over the platform's link, the
 * keyboard, and a 2D canvas. Each square carries its seat number and, above it, its player's
 * nickname. The canvas's `data-squares` mirrors what is drawn, for tests and debugging;
 * `data-transport` names the game channel in use.
 */
import { SUB } from "@pet-game/probe-core";
import { probeRealtimeGame } from "@pet-game/probe-definition";
import {
  type GameClientStatus,
  type PeerConnectionLike,
  RealtimeClient,
  type RealtimeGameClient,
  type RealtimeLink,
  simVersionMismatch,
} from "@pet-game/sync-realtime/client";
import {
  FIELD,
  LABEL_MAX_WIDTH,
  type LabelBox,
  SEAT_COLOURS,
  buttonOf,
  drawnSquares,
  fitLabel,
  placeLabels,
  texts,
} from "./view.ts";

const SIZE = 40;

function createPeerConnection(): PeerConnectionLike {
  return new RTCPeerConnection();
}

const LABEL_FONT = "600 14px system-ui, sans-serif";

function draw(
  context: CanvasRenderingContext2D,
  squares: ReturnType<typeof drawnSquares>,
  seat: number | null,
  nicknameOf: (seat: number) => string | null,
): void {
  context.fillStyle = "#f8fafc";
  context.fillRect(0, 0, FIELD.width, FIELD.height);
  context.fillStyle = "#475569";
  context.fillRect(0, FIELD.floorY, FIELD.width, FIELD.height - FIELD.floorY);
  context.font = "bold 20px system-ui, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const square of squares) {
    context.fillStyle = SEAT_COLOURS[square.seat] ?? "#334155";
    context.fillRect(square.x, square.y, SIZE, SIZE);
    if (square.seat === seat) {
      context.lineWidth = 4;
      context.strokeStyle = "#020617";
      context.strokeRect(square.x + 2, square.y + 2, SIZE - 4, SIZE - 4);
    }
    context.fillStyle = "#ffffff";
    context.fillText(String(square.seat + 1), square.x + SIZE / 2, square.y + SIZE / 2);
  }
  // Nicknames after every square, so a square standing on another never hides a name. `fillText`
  // draws characters, so a nickname can never become markup; a light halo keeps it readable
  // over the field and over another square.
  context.font = LABEL_FONT;
  context.textBaseline = "alphabetic";
  context.lineJoin = "round";
  context.lineWidth = 4;
  context.strokeStyle = "#f8fafc";
  context.fillStyle = "#0f172a";
  const labels = new Map<number, string>();
  const boxes: LabelBox[] = [];
  for (const square of squares) {
    const name = nicknameOf(square.seat);
    if (name === null) continue;
    const label = fitLabel(name, LABEL_MAX_WIDTH, (text) => context.measureText(text).width);
    labels.set(square.seat, label);
    boxes.push({
      seat: square.seat,
      centerX: square.x + SIZE / 2,
      top: square.y,
      width: context.measureText(label).width,
    });
  }
  for (const { seat: taken, x, y } of placeLabels(boxes, FIELD.width)) {
    const label = labels.get(taken) ?? "";
    context.strokeText(label, x, y);
    context.fillText(label, x, y);
  }
}

function mount(
  canvas: HTMLCanvasElement,
  link: RealtimeLink,
  onStatus: (status: GameClientStatus) => void,
): { stop(): void } {
  // The tick rate is part of the simVersion, so a room on another rate is on another simVersion.
  const mismatch = simVersionMismatch(probeRealtimeGame.simVersion, link.simVersion);
  if (mismatch !== null || link.tickHz !== probeRealtimeGame.tickHz) {
    onStatus(mismatch ?? "outdated");
    return { stop: () => {} };
  }
  canvas.width = FIELD.width;
  canvas.height = FIELD.height;
  const context = canvas.getContext("2d");
  const client = new RealtimeClient({
    game: probeRealtimeGame,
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
  const buttons = () => [...held.values()].reduce((bits, bit) => bits | bit, 0);
  const keyDown = (event: KeyboardEvent) => {
    const bit = buttonOf(event);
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
    const drawn = client.frame(buttons());
    const next: GameClientStatus = drawn === null ? "syncing" : client.status;
    if (next !== status) {
      status = next;
      onStatus(next);
    }
    canvas.dataset["transport"] = client.transport;
    if (drawn !== null) {
      const squares = drawnSquares(drawn.previous, drawn.current, drawn.alpha);
      if (context !== null) draw(context, squares, link.seat, (seat) => link.nicknameOf(seat));
      canvas.dataset["squares"] = JSON.stringify(
        drawn.current.squares.map((s) => ({
          seat: s.seat,
          x: s.x / SUB,
          y: s.y / SUB,
          ground: s.ground,
          nickname: link.nicknameOf(s.seat),
        })),
      );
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

export const probeRealtimeClient: RealtimeGameClient<HTMLCanvasElement> = {
  gameId: "probe-realtime",
  texts,
  mount,
};
