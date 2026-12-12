import { execFileSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { buildName } from "./src/build-info.ts";

/** The commit being built, when git answers (any checkout); a tree without `.git` falls back to `GITHUB_SHA`. */
function gitCommit(): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return undefined;
  }
}

// Static SPA (ADR-0006). `pnpm build` also writes dist/third-party-licenses.txt (ADR-0023).
// The footer names the build (src/build-info.ts): the short commit, baked into the bundle as `BUILD_NAME`.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  define: {
    BUILD_NAME: JSON.stringify(buildName({ env: process.env, command, gitCommit: gitCommit() })),
  },
  build: { target: "es2024" },
  // Fixed ports: the room server allows only these origins (5173 dev, 4173 preview), so a busy port
  // fails loudly instead of moving to one whose requests would all be refused.
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
}));
