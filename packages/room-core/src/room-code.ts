/**
 * Room codes (ADR-0017, GLOSSARY → room code): 6 characters from a 31-character alphabet
 * with no look-alikes (`0`/`O`, `1`/`I`/`L` removed), ≈ 29.7 bits. Pure: the shell passes
 * random bytes in; reissue rules and rate limits live elsewhere.
 */

export const ROOM_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const ROOM_CODE_LENGTH = 6;

/** A valid room code in canonical form: upper case, no separator. */
export type RoomCode = string & { readonly __brand: "RoomCode" };

const ALPHABET_SIZE = ROOM_CODE_ALPHABET.length;
/** Bytes at or above this limit are rejected so every character is equally likely. */
const UNBIASED_BYTE_LIMIT = 256 - (256 % ALPHABET_SIZE);
const SEPARATORS = /[\s-]/g;
const CANONICAL = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/**
 * Draws a room code from random bytes (values 0–255) by rejection sampling.
 * Returns `null` when the bytes run out before 6 characters are drawn; the shell then
 * calls again with fresh bytes. 12 bytes are enough with probability > 0.999.
 */
export function drawRoomCode(bytes: ArrayLike<number>): RoomCode | null {
  let code = "";
  for (const byte of Array.from(bytes)) {
    if (byte < UNBIASED_BYTE_LIMIT) code += ROOM_CODE_ALPHABET.charAt(byte % ALPHABET_SIZE);
    if (code.length === ROOM_CODE_LENGTH) return isRoomCode(code) ? code : null;
  }
  return null;
}

/**
 * Reads a code as a player typed or pasted it: case, spaces and hyphens are ignored.
 * Returns `null` for anything that is not a valid room code.
 */
export function parseRoomCode(input: string): RoomCode | null {
  const canonical = input.replace(SEPARATORS, "").toUpperCase();
  return isRoomCode(canonical) ? canonical : null;
}

/** True when `value` is a room code in canonical form. */
export function isRoomCode(value: string): value is RoomCode {
  return CANONICAL.test(value);
}

/** Shows a code in two groups of three for reading aloud, for example `K7M-Q4X`. */
export function formatRoomCode(code: RoomCode): string {
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}
