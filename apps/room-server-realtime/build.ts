// Bundles the server into one ES module, `dist/server/main.js`, for the container image
// (ADR-0007 → Deploy only what changed: images). Node refuses to strip types from files under
// node_modules, so the image cannot run the workspace's TypeScript sources the way `pnpm dev`
// does; esbuild strips them here instead. node-datachannel stays outside: a native addon with a prebuilt binary per platform, installed into the image by `pnpm deploy` (Dockerfile).
import { build } from "esbuild";

await build({
  entryPoints: ["src/main.ts"],
  outfile: "dist/server/main.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node26",
  external: ["node-datachannel"],
  sourcemap: "linked",
  // CommonJS dependencies (ws) call require() for Node's built-ins; an ES module has no require.
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  logLevel: "info",
});
