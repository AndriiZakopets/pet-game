// Lint fixture (src/purity.test.ts): a core file importing a Node module must fail lint.
import { readFileSync } from "node:fs";
import path from "path";

export const read = (file: string): string => readFileSync(path.join("x", file), "utf8");
