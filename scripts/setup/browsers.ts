// Which Playwright browsers `pnpm run setup` installs (ADR-0011), as pure functions.

export type Browsers = "chromium" | "all" | "none";

/**
 * Reads the setup flags: none → Chromium (what PR e2e runs), `--all` → Chromium, Firefox and
 * WebKit, `--no-browsers` → none (CI jobs without e2e). A bare `--` (from `pnpm run setup -- …`)
 * is ignored. Returns an error message for anything else.
 */
export function parseSetupArgs(args: readonly string[]): { browsers: Browsers } | { error: string } {
  const flags = args.filter((a) => a !== "--");
  const unknown = flags.filter((a) => a !== "--all" && a !== "--no-browsers");
  if (unknown.length > 0) return { error: `unknown option ${unknown.join(" ")} (use --all or --no-browsers)` };
  if (flags.includes("--all") && flags.includes("--no-browsers"))
    return { error: "--all and --no-browsers cannot be used together" };
  if (flags.includes("--all")) return { browsers: "all" };
  if (flags.includes("--no-browsers")) return { browsers: "none" };
  return { browsers: "chromium" };
}

export interface Machine {
  readonly platform: string;
  /** True when running as root, or in CI where the runner has passwordless sudo. */
  readonly canInstallSystemPackages: boolean;
}

/**
 * Arguments for `playwright install`, or null when nothing is installed. On Linux, where the
 * setup may install system packages, `--with-deps` adds the browsers' system libraries.
 */
export function playwrightInstallArgs(browsers: Browsers, machine: Machine): string[] | null {
  if (browsers === "none") return null;
  const names = browsers === "all" ? ["chromium", "firefox", "webkit"] : ["chromium"];
  const deps = machine.platform === "linux" && machine.canInstallSystemPackages ? ["--with-deps"] : [];
  return ["install", ...deps, ...names];
}
