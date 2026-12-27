// The smallest renderer that makes Hurtom playable and testable: plain shapes on a 2D canvas. It
// draws a `Scene` (view.ts) and nothing else, so the PixiJS renderer (#75) replaces this file
// without touching the wiring in index.ts.
//
// The canvas's backing store is in device pixels (index.ts sizes it with `backingSize`); one
// transform maps the 512 × 288 view onto it, so every player sees the same view, drawn sharp at
// any size. Each kind of object differs by shape or pattern as well as colour, so a greyscale
// picture still tells them apart (accessibility.md → Games 3): bodies are numbered squares,
// solid ground is plain, a gate is slatted with a dashed frame where it has opened, a plate is a
// raised cap on a dark base that sinks when pressed, the line from a plate to its gate is dotted
// and turns solid while the plate is held, and the exit has a checkered band. Nothing animates on
// its own: whatever moves, moves with the game's state, so nothing flashes (Games 1).
import { BODY_PX } from "@pet-game/hurtom-core";
import {
  type FittedLabel,
  type LabelBox,
  type Rect,
  SEAT_COLOURS,
  type Scene,
  type SceneGate,
  type SceneLink,
  VIEW,
  placeLabels,
} from "./view.ts";

/** The nicknames' font; `labelFitter` measures with it, so a change here needs a new fitter. */
export const LABEL_FONT = "600 10px system-ui, sans-serif";
const SEAT_FONT = "bold 11px system-ui, sans-serif";

/** The picture's colours. The canvas is its own lit picture, the same on a light or a dark page. */
const COLOUR = {
  sky: "#f1f5f9",
  ground: "#475569",
  exitFill: "#dcfce7",
  exitStripe: "#86efac",
  exitFrame: "#15803d",
  checkDark: "#14532d",
  checkLight: "#ffffff",
  gate: "#92400e",
  gateSlat: "#d97706",
  gateEdge: "#451a03",
  plateBase: "#1e293b",
  plateCap: "#f59e0b",
  plateEdge: "#78350f",
  linkOff: "#64748b",
  linkOn: "#b45309",
  body: "#334155",
  bodyEdge: "#0f172a",
  seatNumber: "#ffffff",
  own: "#020617",
  label: "#0f172a",
  halo: "#f8fafc",
} as const;

/**
 * Draws `scene` onto the whole canvas, with the player's own body outlined and each body's
 * nickname above it. `fit` gives a nickname as drawn (`labelFitter` with `LABEL_FONT`).
 */
export function drawScene(
  context: CanvasRenderingContext2D,
  scene: Scene,
  ownSeat: number | null,
  nicknameOf: (seat: number) => string | null,
  fit: (name: string) => FittedLabel,
): void {
  const sx = context.canvas.width / VIEW.width;
  const sy = context.canvas.height / VIEW.height;
  // The view's left edge is the camera's, moved by whole device pixels so edges stay sharp while it
  // scrolls.
  const shift = -Math.round(scene.cameraX * sx);
  // A world rectangle filled with its edges on whole device pixels: at a fractional scale, two
  // rectangles that touch (the rows of a wall) would otherwise show a faint seam between them.
  const fill = (colour: string, r: Rect) => {
    const left = Math.round(r.x * sx) + shift;
    const top = Math.round(r.y * sy);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = colour;
    context.fillRect(left, top, Math.round((r.x + r.w) * sx) + shift - left, Math.round((r.y + r.h) * sy) - top);
    context.setTransform(sx, 0, 0, sy, shift, 0);
  };
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = COLOUR.sky;
  context.fillRect(0, 0, context.canvas.width, context.canvas.height);
  // World coordinates from here.
  context.setTransform(sx, 0, 0, sy, shift, 0);
  drawExit(context, scene.exit);
  for (const solid of scene.solids) fill(COLOUR.ground, solid);
  for (const link of scene.links) drawLink(context, link);
  for (const gate of scene.gates) drawGate(context, gate);
  for (const plate of scene.plates) drawPlate(context, plate, false);
  for (const button of scene.buttons) drawPlate(context, button, true);
  context.font = SEAT_FONT;
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const body of scene.bodies) {
    fill(SEAT_COLOURS[body.seat] ?? COLOUR.body, body);
    const own = body.seat === ownSeat;
    context.lineWidth = own ? 3 : 1;
    context.strokeStyle = own ? COLOUR.own : COLOUR.bodyEdge;
    const inset = context.lineWidth / 2;
    context.strokeRect(body.x + inset, body.y + inset, BODY_PX - 2 * inset, BODY_PX - 2 * inset);
    context.fillStyle = COLOUR.seatNumber;
    context.fillText(String(body.seat + 1), body.x + BODY_PX / 2, body.y + BODY_PX / 2 + 0.5);
  }
  // Nicknames last and in view coordinates, so a body standing on another never hides a name.
  // `fillText` draws characters, so a nickname can never become markup; a light halo keeps it
  // readable over the level and over another body.
  context.setTransform(sx, 0, 0, sy, 0, 0);
  context.font = LABEL_FONT;
  context.textBaseline = "alphabetic";
  context.lineJoin = "round";
  context.lineWidth = 3;
  context.strokeStyle = COLOUR.halo;
  context.fillStyle = COLOUR.label;
  const labels = new Map<number, string>();
  const boxes: LabelBox[] = [];
  for (const body of scene.bodies) {
    const name = nicknameOf(body.seat);
    if (name === null) continue;
    const { text, width } = fit(name);
    labels.set(body.seat, text);
    boxes.push({ seat: body.seat, centerX: body.x - scene.cameraX + BODY_PX / 2, top: body.y, width });
  }
  for (const { seat, x, y } of placeLabels(boxes, VIEW.width)) {
    const label = labels.get(seat) ?? "";
    context.strokeText(label, x, y);
    context.fillText(label, x, y);
  }
}

/** The exit zone: light stripes in a dashed frame, under a checkered band along its top. */
function drawExit(context: CanvasRenderingContext2D, exit: Rect): void {
  context.fillStyle = COLOUR.exitFill;
  context.fillRect(exit.x, exit.y, exit.w, exit.h);
  context.save();
  context.beginPath();
  context.rect(exit.x, exit.y, exit.w, exit.h);
  context.clip();
  context.strokeStyle = COLOUR.exitStripe;
  context.lineWidth = 3;
  for (let d = -exit.h; d < exit.w; d += 12) {
    context.beginPath();
    context.moveTo(exit.x + d, exit.y + exit.h);
    context.lineTo(exit.x + d + exit.h, exit.y);
    context.stroke();
  }
  const square = 6;
  for (let row = 0; row < 2; row++)
    for (let col = 0; col * square < exit.w; col++) {
      context.fillStyle = (row + col) % 2 === 0 ? COLOUR.checkDark : COLOUR.checkLight;
      context.fillRect(exit.x + col * square, exit.y + row * square, square, square);
    }
  context.restore();
  context.lineWidth = 2;
  context.strokeStyle = COLOUR.exitFrame;
  context.setLineDash([6, 4]);
  context.strokeRect(exit.x + 1, exit.y + 1, exit.w - 2, exit.h - 2);
  context.setLineDash([]);
}

/** A gate: its solid part slatted, and a dashed frame over the whole box once it has opened. */
function drawGate(context: CanvasRenderingContext2D, gate: SceneGate): void {
  const { frame, solid } = gate;
  if (solid !== null) {
    context.fillStyle = COLOUR.gate;
    context.fillRect(solid.x, solid.y, solid.w, solid.h);
    context.fillStyle = COLOUR.gateSlat;
    for (let y = solid.y + solid.h - 8; y > solid.y; y -= 8) context.fillRect(solid.x + 3, y, solid.w - 6, 2);
    context.lineWidth = 2;
    context.strokeStyle = COLOUR.gateEdge;
    context.strokeRect(solid.x + 1, solid.y + 1, solid.w - 2, solid.h - 2);
  }
  if (solid === null || solid.h < frame.h) {
    context.lineWidth = 1.5;
    context.strokeStyle = COLOUR.gateEdge;
    context.setLineDash([4, 4]);
    context.strokeRect(frame.x + 0.75, frame.y + 0.75, frame.w - 1.5, frame.h - 1.5);
    context.setLineDash([]);
  }
}

/** A plate (or a button, round-capped): a dark base and a bright cap, raised while off, sunk while on. */
function drawPlate(context: CanvasRenderingContext2D, plate: Rect & { readonly on: boolean }, round: boolean): void {
  const bottom = plate.y + plate.h;
  const base = 2;
  const capH = plate.on ? 1.5 : 5;
  context.fillStyle = COLOUR.plateBase;
  context.fillRect(plate.x, bottom - base, plate.w, base);
  const cap = { x: plate.x + 3, y: bottom - base - capH, w: plate.w - 6, h: capH };
  context.beginPath();
  if (round) context.roundRect(cap.x, cap.y, cap.w, cap.h, [capH, capH, 0, 0]);
  else context.rect(cap.x, cap.y, cap.w, cap.h);
  context.fillStyle = COLOUR.plateCap;
  context.fill();
  context.lineWidth = 1;
  context.strokeStyle = COLOUR.plateEdge;
  context.stroke();
}

/** The line from a plate to its gate: dotted while the plate is off, solid while it is held. */
function drawLink(context: CanvasRenderingContext2D, link: SceneLink): void {
  const [first, ...rest] = link.points;
  const last = link.points.at(-1);
  if (first === undefined || last === undefined) return;
  context.beginPath();
  context.moveTo(first.x, first.y);
  for (const p of rest) context.lineTo(p.x, p.y);
  context.lineWidth = link.on ? 2 : 1.5;
  context.strokeStyle = link.on ? COLOUR.linkOn : COLOUR.linkOff;
  context.setLineDash(link.on ? [] : [2, 3]);
  context.stroke();
  context.setLineDash([]);
  context.beginPath();
  context.arc(last.x, last.y, 2.5, 0, Math.PI * 2);
  context.fillStyle = link.on ? COLOUR.linkOn : COLOUR.linkOff;
  context.fill();
}
