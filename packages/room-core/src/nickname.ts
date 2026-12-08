/**
 * Nickname rules (security-privacy.md → Anonymous access 3): Unicode NFC, no control,
 * zero-width-space or bidi-override characters, whitespace collapsed, 1–24 characters
 * (code points). The same function runs in the browser (form validation) and on the server
 * (the authority). Nicknames are always rendered as text. The profanity filter is #40.
 */

export const NICKNAME_MAX_LENGTH = 24;

/** Control characters, zero-width space, LRM/RLM, bidi embeddings, overrides and isolates, word joiners, BOM. */
const INVISIBLE = /[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/gu;
const WHITESPACE = /\s+/gu;

/** The nickname as it is stored and shown, or `null` when nothing valid is left or it is too long. */
export function normalizeNickname(input: string): string | null {
  const name = input.normalize("NFC").replace(INVISIBLE, "").replace(WHITESPACE, " ").trim();
  const length = Array.from(name).length; // code points; a ZWJ emoji counts as several
  return length === 0 || length > NICKNAME_MAX_LENGTH ? null : name;
}
