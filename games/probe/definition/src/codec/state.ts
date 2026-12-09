/**
 * `probe-realtime`'s state codec (exact, binary): a count, then 15 bytes per square: seat (u8),
 * x, y, vy (i32), flags (u8: bit 0 jump held) and ground (i8: a seat, -1 floor, -2 air).
 * Decoding checks every field, so a malformed snapshot is `null`, never a broken state.
 */
import { AIR, MAX_SQUARES, type Square, type SquaresState } from "@pet-game/probe-core";

const SQUARE_BYTES = 15;

export function encodeSquares(state: SquaresState): Uint8Array {
  const out = new Uint8Array(1 + state.squares.length * SQUARE_BYTES);
  const view = new DataView(out.buffer);
  out[0] = state.squares.length;
  state.squares.forEach((s, i) => {
    const at = 1 + i * SQUARE_BYTES;
    view.setUint8(at, s.seat);
    view.setInt32(at + 1, s.x, true);
    view.setInt32(at + 5, s.y, true);
    view.setInt32(at + 9, s.vy, true);
    view.setUint8(at + 13, s.jumpHeld ? 1 : 0);
    view.setInt8(at + 14, s.ground);
  });
  return out;
}

export function decodeSquares(bytes: Uint8Array): SquaresState | null {
  const count = bytes[0];
  if (count === undefined || count > MAX_SQUARES || bytes.length !== 1 + count * SQUARE_BYTES) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const squares: Square[] = [];
  for (let i = 0; i < count; i++) {
    const at = 1 + i * SQUARE_BYTES;
    const seat = view.getUint8(at);
    const flags = view.getUint8(at + 13);
    const ground = view.getInt8(at + 14);
    const previous = squares.at(-1);
    if (seat >= MAX_SQUARES || (previous !== undefined && previous.seat >= seat)) return null;
    if (flags > 1 || ground < AIR || ground >= MAX_SQUARES || ground === seat) return null;
    squares.push({
      seat,
      x: view.getInt32(at + 1, true),
      y: view.getInt32(at + 5, true),
      vy: view.getInt32(at + 9, true),
      jumpHeld: flags === 1,
      ground,
    });
  }
  return { squares };
}
