// A tiny realtime game for the kit's own tests (the platform never imports a real game): each
// seat has a position that moves by its input every tick (bit 1: +1, bit 2: -1).
import type { RealtimeGame } from "../game.ts";

/** Position by seat; `null` for an empty seat. */
export type WalkState = readonly (number | null)[];

export const walkGame: RealtimeGame<WalkState> = {
  tickHz: 100,
  simVersion: 1,
  maxPlayers: 4,
  inputMask: 3,
  initialState: () => [null, null, null, null],
  addPlayer: (state, seat) => state.map((p, i) => (i === seat ? (p ?? seat * 100) : p)),
  removePlayer: (state, seat) => state.map((p, i) => (i === seat ? null : p)),
  step: (state, inputs) =>
    state.map((p, seat) => {
      if (p === null) return null;
      const bits = inputs[seat] ?? 0;
      return p + (bits & 1) - ((bits >> 1) & 1);
    }),
  encodeState: (state) => {
    const out = new Uint8Array(state.length * 4);
    const view = new DataView(out.buffer);
    state.forEach((p, i) => view.setInt32(i * 4, p ?? -0x8000_0000, true));
    return out;
  },
  decodeState: (bytes) => {
    if (bytes.length !== 16) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return [0, 1, 2, 3].map((i) => {
      const p = view.getInt32(i * 4, true);
      return p === -0x8000_0000 ? null : p;
    });
  },
  hashState: (state) => state.reduce<number>((h, p) => Math.imul(h ^ (p ?? 7), 16_777_619) >>> 0, 2_166_136_261),
  isSafePoint: (_state, tick) => tick % 100 === 0,
};

/** The walk game with a restart: every seated player back to its starting position. */
export const walkRestartGame: RealtimeGame<WalkState> = {
  ...walkGame,
  restart: (state) => state.map((p, seat) => (p === null ? null : seat * 100)),
};

/**
 * The walk game with a delta codec: the state's bytes XOR the base's, then trailing zero bytes cut
 * (an unchanged state is an empty delta). Exact, and `null` for bytes longer than a state.
 */
export const walkDeltaGame: RealtimeGame<WalkState> = {
  ...walkGame,
  delta: {
    encode: (base, state) => {
      const a = walkGame.encodeState(base);
      const b = walkGame.encodeState(state);
      const out = b.map((byte, i) => byte ^ (a[i] ?? 0));
      let end = out.length;
      while (end > 0 && out[end - 1] === 0) end--;
      return out.slice(0, end);
    },
    decode: (base, bytes) => {
      const a = walkGame.encodeState(base);
      if (bytes.length > a.length) return null;
      return walkGame.decodeState(a.map((byte, i) => byte ^ (bytes[i] ?? 0)));
    },
  },
};
