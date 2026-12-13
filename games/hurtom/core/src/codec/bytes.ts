/**
 * The byte-level pieces of the game's wire codecs (#69): a bounded writer, a reader that never
 * throws, LEB128 varints and zigzag integers. Pure.
 *
 * Every encoding has exactly one byte form: a varint has no padding byte and fits 32 bits, so a
 * decoder that accepts some bytes re-encodes them to the same bytes.
 */

/** The largest value a varint holds: an unsigned 32-bit integer. */
export const MAX_U32 = 0xffff_ffff;
/** A varint is at most this many bytes (32 bits, 7 a byte). */
export const MAX_VARINT_BYTES = 5;

/** Why a decoder refused some bytes. */
export type DecodeError =
  /** More bytes than the format's largest message: refused before parsing. */
  | "too-long"
  /** The bytes end inside the message. */
  | "truncated"
  /** Bytes after the end of the message. */
  | "trailing"
  /** A codec version this build does not read. */
  | "version"
  /** Not the one canonical encoding: an unknown kind, a padded varint, a flag for an absent value. */
  | "malformed"
  /** A value outside its field's range. */
  | "range"
  /** A delta whose base is missing or does not fit it. */
  | "base";

export type Decoded<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: DecodeError };

export const decoded = <T>(value: T): Decoded<T> => ({ ok: true, value });
export const refused = <T>(error: DecodeError): Decoded<T> => ({ ok: false, error });

/** Zigzag: a signed 32-bit integer as an unsigned one, small magnitudes small (0, -1, 1, -2 → 0, 1, 2, 3). */
export const zigzag = (n: number): number => ((n << 1) ^ (n >> 31)) >>> 0;
/** The inverse of `zigzag`: back to a signed 32-bit integer. */
export const unzigzag = (z: number): number => (z >>> 1) ^ -(z & 1);

/** Appends bytes to a buffer of a fixed capacity; writing past it is a bug in the caller (`RangeError`). */
export class ByteWriter {
  private readonly out: Uint8Array;
  private at = 0;

  constructor(capacity: number) {
    this.out = new Uint8Array(capacity);
  }

  byte(value: number): void {
    if (this.at >= this.out.length) throw new RangeError("ByteWriter: past its capacity");
    this.out[this.at++] = value;
  }

  /** An unsigned 32-bit integer as a LEB128 varint. */
  varint(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > MAX_U32) throw new RangeError(`varint: ${value}`);
    let rest = value;
    while (rest > 0x7f) {
      this.byte((rest & 0x7f) | 0x80);
      rest = Math.floor(rest / 128);
    }
    this.byte(rest);
  }

  /** A signed 32-bit integer, zigzag then varint. */
  signed(value: number): void {
    this.varint(zigzag(value));
  }

  bytes(): Uint8Array {
    return this.out.slice(0, this.at);
  }
}

/** Reads bytes front to back; a read past the end or a non-canonical varint sets `error` and returns 0. */
export class ByteReader {
  private readonly input: Uint8Array;
  private at = 0;
  /** The first problem met; once set, every read returns 0. */
  error: DecodeError | null = null;

  constructor(input: Uint8Array) {
    this.input = input;
  }

  private fail(error: DecodeError): number {
    this.error ??= error;
    return 0;
  }

  byte(): number {
    if (this.error !== null) return 0;
    const value = this.input[this.at];
    if (value === undefined) return this.fail("truncated");
    this.at++;
    return value;
  }

  /** An unsigned 32-bit varint, refused when padded or past 32 bits. */
  varint(): number {
    let value = 0;
    for (let i = 0; i < MAX_VARINT_BYTES; i++) {
      const b = this.byte();
      if (this.error !== null) return 0;
      value += (b & 0x7f) * 2 ** (7 * i);
      if ((b & 0x80) === 0) {
        // A last byte of 0 after the first pads the value; a fifth byte holds only 4 bits.
        if (i > 0 && b === 0) return this.fail("malformed");
        return value > MAX_U32 ? this.fail("malformed") : value;
      }
    }
    return this.fail("malformed");
  }

  signed(): number {
    return unzigzag(this.varint());
  }

  /** `trailing` when bytes are left; the error met earlier otherwise. */
  end(): DecodeError | null {
    if (this.error === null && this.at !== this.input.length) this.error = "trailing";
    return this.error;
  }
}
