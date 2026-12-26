// The smallest renderer that makes Hurtom playable and testable: plain shapes on a 2D canvas. It
// draws a `Scene` (view.ts) and nothing else, so the PixiJS renderer (#75) replaces this file
// without touching the wiring in index.ts.
import { BODY_PX } from "@pet-game/hurtom-core";
import {
  LABEL_MAX_WIDTH,
  type LabelBox,
  type Rect,
  SEAT_COLOURS,
  type Scene,
  VIEW,
  fitLabel,
  placeLabels,
} from "./view.ts";

const LABEL_FONT = "600 10px system-ui, sans-serif";
const SEAT_FONT = "bold 12px system-ui, sans-serif";

/** Draws `scene` with the player's own body outlined and each body's nickname above it. */
export function drawScene(
  context: CanvasRenderingContext2D,
  scene: Scene,
  ownSeat: number | null,
  nicknameOf: (seat: number) => string | null,
): void {
  const fill = (colour: string, r: Rect) => {
    context.fillStyle = colour;
    context.fillRect(r.x, r.y, r.w, r.h);
  };
  context.setTransform(1, 0, 0, 1, 0, 0);
  fill("#f8fafc", { x: 0, y: 0, w: VIEW.width, h: VIEW.height });
  // World coordinates from here: the view's left edge is the camera's.
  context.setTransform(1, 0, 0, 1, -Math.round(scene.cameraX), 0);
  // The exit zone: a light fill with diagonal stripes and a dashed frame, so it reads by pattern and
  // not by its colour alone (accessibility.md rule 3; the game's help names it so).
  const { exit } = scene;
  fill("#dcfce7", exit);
  context.save();
  context.beginPath();
  context.rect(exit.x, exit.y, exit.w, exit.h);
  context.clip();
  context.strokeStyle = "#86efac";
  context.lineWidth = 3;
  for (let d = -exit.h; d < exit.w; d += 12) {
    context.beginPath();
    context.moveTo(exit.x + d, exit.y + exit.h);
    context.lineTo(exit.x + d + exit.h, exit.y);
    context.stroke();
  }
  context.restore();
  context.lineWidth = 2;
  context.strokeStyle = "#15803d";
  context.setLineDash([6, 4]);
  context.strokeRect(exit.x + 1, exit.y + 1, exit.w - 2, exit.h - 2);
  context.setLineDash([]);
  for (const solid of scene.solids) fill("#475569", solid);
  for (const gate of scene.gates) fill("#78350f", gate);
  for (const plate of scene.plates) fill(plate.on ? "#f59e0b" : "#94a3b8", plate);
  for (const button of scene.buttons) fill(button.on ? "#f59e0b" : "#64748b", button);
  context.font = SEAT_FONT;
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const body of scene.bodies) {
    fill(SEAT_COLOURS[body.seat] ?? "#334155", body);
    if (body.seat === ownSeat) {
      context.lineWidth = 3;
      context.strokeStyle = "#020617";
      context.strokeRect(body.x + 1.5, body.y + 1.5, BODY_PX - 3, BODY_PX - 3);
    }
    context.fillStyle = "#ffffff";
    context.fillText(String(body.seat + 1), body.x + BODY_PX / 2, body.y + BODY_PX / 2);
  }
  // Nicknames last and in view coordinates, so a body standing on another never hides a name.
  // `fillText` draws characters, so a nickname can never become markup; a light halo keeps it
  // readable over the level and over another body.
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.font = LABEL_FONT;
  context.textBaseline = "alphabetic";
  context.lineJoin = "round";
  context.lineWidth = 3;
  context.strokeStyle = "#f8fafc";
  context.fillStyle = "#0f172a";
  const labels = new Map<number, string>();
  const boxes: LabelBox[] = [];
  for (const body of scene.bodies) {
    const name = nicknameOf(body.seat);
    if (name === null) continue;
    const label = fitLabel(name, LABEL_MAX_WIDTH, (text) => context.measureText(text).width);
    labels.set(body.seat, label);
    boxes.push({
      seat: body.seat,
      centerX: body.x - scene.cameraX + BODY_PX / 2,
      top: body.y,
      width: context.measureText(label).width,
    });
  }
  for (const { seat, x, y } of placeLabels(boxes, VIEW.width)) {
    const label = labels.get(seat) ?? "";
    context.strokeText(label, x, y);
    context.fillText(label, x, y);
  }
}
