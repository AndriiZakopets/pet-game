import { defineConfig } from "vitest/config";

// The checks only: `form-a.ts` runs two builds and is `pnpm test:release`, not part of `pnpm test`.
export default defineConfig({ test: { include: ["src/**/*.test.ts"] } });
