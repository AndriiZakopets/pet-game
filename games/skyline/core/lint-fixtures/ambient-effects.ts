// Lint fixture (src/purity.test.ts): ambient globals and shell packages must fail lint in core.
import { z } from "zod";

export const now = (): number => Date.now() + performance.now();
export const log = (): void => console.log(z.string());
