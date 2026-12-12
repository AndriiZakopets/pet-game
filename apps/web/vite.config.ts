import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { resolveBuildLabel } from "./src/build-info.ts";

/** The commit being built: git first (any checkout), else the CI's `GITHUB_SHA` (a tree without `.git`). */
function currentCommit(): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return process.env["GITHUB_SHA"];
  }
}

function rootVersion(): string {
  const root: unknown = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  return typeof root === "object" && root !== null && "version" in root && typeof root.version === "string"
    ? root.version
    : "";
}

// Static SPA (ADR-0006). `pnpm build` also writes dist/third-party-licenses.txt (ADR-0023).
// The footer's build label (src/build-info.ts) is baked into the bundle as `BUILD_LABEL`: the release
// version when release.yml sets RELEASE_BUILD=true (the Release PR commit), else the short commit.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  define: {
    BUILD_LABEL: JSON.stringify(
      resolveBuildLabel({
        packageVersion: rootVersion(),
        commit: currentCommit(),
        release: process.env["RELEASE_BUILD"] === "true",
        serve: command === "serve",
      }),
    ),
  },
  build: { target: "es2024" },
  // Fixed ports: the room server allows only these origins (5173 dev, 4173 preview), so a busy port
  // fails loudly instead of moving to one whose requests would all be refused.
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
}));
