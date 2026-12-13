/**
 * The input codec (#69): the inputs one client sends in one display frame, bit-packed and bounded.
 * Pure.
 *
 * Layout: the codec version (one byte), the first tick (varint), the number of ticks (one byte,
 * 1 to `MAX_FRAME_INPUTS`), then each tick's input bits (`INPUT_MASK`, 4 bits) two to a byte, the
 * earlier tick in the low half; an odd count leaves the last high half zero. A frame of 4 ticks at
 * tick 100,000 is 7 bytes; the largest message is `MAX_INPUT_BYTES`.
 *
 * Versioned for live compatibility (live-compatibility.md rule 2): a change to the layout is a new
 * `INPUT_CODEC_VERSION`, and the decoder keeps reading the previous one (README.md → Wire codecs).
 */
import { INPUT_MASK } from "../input.ts";
import { ByteReader, ByteWriter, type Decoded, MAX_U32, MAX_VARINT_BYTES, decoded, refused } from "./bytes.ts";

/** The input codec's version; the first byte of every input message. */
export const INPUT_CODEC_VERSION = 1;
/** Ticks in one message at most: a display frame plus the resend window at 256 Hz (the kit's `MAX_INPUTS`). */
export const MAX_FRAME_INPUTS = 64;
/** The largest input message: version, first tick, count and the packed inputs. */
export const MAX_INPUT_BYTES = 1 + MAX_VARINT_BYTES + 1 + MAX_FRAME_INPUTS / 2;

/** One client's inputs for ticks `firstTick`, `firstTick + 1`, …; each entry is input bits. */
export interface InputFrame {
  readonly firstTick: number;
  readonly inputs: readonly number[];
}

/** Encodes a frame; throws a `RangeError` on values outside the format (a bug in the caller, never input). */
export function encodeInputs(frame: InputFrame): Uint8Array {
  const { firstTick, inputs } = frame;
  const count = inputs.length;
  if (count === 0 || count > MAX_FRAME_INPUTS) throw new RangeError(`encodeInputs: ${count} ticks`);
  if (!Number.isInteger(firstTick) || firstTick < 0 || firstTick + count - 1 > MAX_U32) {
    throw new RangeError(`encodeInputs: first tick ${firstTick}`);
  }
  if (!inputs.every((bits) => Number.isInteger(bits) && (bits & ~INPUT_MASK) === 0)) {
    throw new RangeError("encodeInputs: input bits outside INPUT_MASK");
  }
  const out = new ByteWriter(MAX_INPUT_BYTES);
  out.byte(INPUT_CODEC_VERSION);
  out.varint(firstTick);
  out.byte(count);
  for (let i = 0; i < count; i += 2) out.byte((inputs[i] ?? 0) | ((inputs[i + 1] ?? 0) << 4));
  return out.bytes();
}

/** Decodes one input message, or says why the bytes are not exactly one; never throws. */
export function decodeInputs(bytes: Uint8Array): Decoded<InputFrame> {
  if (bytes.length > MAX_INPUT_BYTES) return refused("too-long");
  const read = new ByteReader(bytes);
  const version = read.byte();
  if (read.error === null && version !== INPUT_CODEC_VERSION) return refused("version");
  const firstTick = read.varint();
  const count = read.byte();
  if (read.error === null && (count === 0 || count > MAX_FRAME_INPUTS)) return refused("range");
  if (read.error === null && firstTick + count - 1 > MAX_U32) return refused("range");
  const inputs: number[] = [];
  for (let i = 0; i < count; i += 2) {
    const pair = read.byte();
    inputs.push(pair & INPUT_MASK);
    if (i + 1 < count) inputs.push(pair >> 4);
    // The unused high half of an odd count is zero, so a frame has one encoding.
    else if (pair >> 4 !== 0) return refused("malformed");
  }
  const error = read.end();
  return error === null ? decoded({ firstTick, inputs }) : refused(error);
}
