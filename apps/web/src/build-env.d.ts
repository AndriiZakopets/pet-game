import type { BuildLabel } from "./build-info.ts";

declare global {
  /** The build's footer label, baked into the bundle by vite.config.ts (`define`). */
  const BUILD_LABEL: BuildLabel;
}
