/**
 * `probe-realtime`'s client bundle (ADR-0007 → `games/<id>/client`), loaded lazily by the web
 * shell once the room is in game: the `sync-realtime` client over the platform's link, the
 * keyboard, and a 2D canvas. The canvas's `data-squares` mirrors what is drawn, for tests and
 * debugging; `data-transport` names the game channel in use.
 */
import { SUB } from "@pet-game/probe-core";
import { probeRealtimeGame } from "@pet-game/probe-definition";
import {
  type GameClientStatus,
  type PeerConnectionLike,
  RealtimeClient,
  type RealtimeGameClient,
  type RealtimeLink,
} from "@pet-game/sync-realtime/client";
import { FIELD, SEAT_COLOURS, buttonOf, drawnSquares, texts } from "./view.ts";

const SIZE = 40;

function createPeerConnection(): PeerConnectionLike {
  return new RTCPeerConnection();
}

function draw(context: CanvasRenderingContext2D, squares: ReturnType<typeof drawnSquares>, seat: number | null): void {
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
}

function mount(
  canvas: HTMLCanvasElement,
  link: RealtimeLink,
  onStatus: (status: GameClientStatus) => void,
): { stop(): void } {
  if (link.simVersion !== probeRealtimeGame.simVersion || link.tickHz !== probeRealtimeGame.tickHz) {
    onStatus("outdated");
    return { stop: () => {} };
  }
  canvas.width = FIELD.width;
  canvas.height = FIELD.height;
  const context = canvas.getContext("2d");
  const client = new RealtimeClient({
    game: probeRealtimeGame,
    config: link.config,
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
      if (context !== null) draw(context, squares, link.seat);
      canvas.dataset["squares"] = JSON.stringify(
        drawn.current.squares.map((s) => ({ seat: s.seat, x: s.x / SUB, y: s.y / SUB, ground: s.ground })),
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
