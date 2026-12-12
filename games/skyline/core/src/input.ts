/** Input actions as a per-tick bit set (design.md → Players and input). Pure constants. */

/** Each action's bit; `interact` is in the set but unused by the demo. */
export const INPUT = { left: 1, right: 2, jump: 4, interact: 8 } as const;
/** Every input bit; other bits are not input. */
export const INPUT_MASK = 0b1111;

/** Whether `input` holds the action `bit`. */
export const holds = (input: number, bit: number): boolean => (input & bit) !== 0;
