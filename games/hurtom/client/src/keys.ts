// The keys the player holds, pure (#261): which inputs they press now, and the one rule that keeps
// input from sticking: every held key is let go when the field loses focus (the menu opening moves
// focus into its dialog, a click elsewhere or another window does too), because the key's release
// then goes to somewhere else and the game would never hear it.
import { type KeyPress, inputOf } from "./view.ts";

export class KeyHold {
  /** The inputs of the keys held now, by `KeyboardEvent.code`. */
  readonly #held = new Map<string, number>();

  /** A key went down. Returns whether it is one of the game's, which the caller keeps from scrolling the page. */
  press(key: KeyPress): boolean {
    const bit = inputOf(key);
    if (bit === 0) return false;
    this.#held.set(key.code, bit);
    return true;
  }

  /** A key went up: whatever modifier is down now, the key is no longer held. */
  release(code: string): void {
    this.#held.delete(code);
  }

  /** Focus left the field: nothing is held. */
  releaseAll(): void {
    this.#held.clear();
  }

  /** The input bits of every key held now, combined. */
  inputs(): number {
    let bits = 0;
    for (const bit of this.#held.values()) bits |= bit;
    return bits;
  }
}
