// Lint fixture (src/purity.test.ts): exactly specified Math and relative imports pass in core.
import { fx } from "../src/fixed.ts";

export const ok = (t: number): number => Math.floor(t) + Math.abs(t) + Math.imul(t, 3) + Math.sqrt(t) + fx(1);
