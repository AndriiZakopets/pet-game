// The package boundaries (engineering.md → Package boundaries; ADR-0017 as amended by ADR-0007),
// checked on the workspace's package.json dependencies (#43). With pnpm's strict dependencies a
// package can import only what it declares, so a dependency it may not have is an import it may
// not make. Packages are classified by their folder, so a new game needs no change here.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

export interface WorkspacePackage {
  /** The folder, relative to the repository root, with `/`. */
  readonly dir: string;
  readonly name: string;
  /** `dependencies`, `optionalDependencies` and `peerDependencies`: what the package needs at run time. */
  readonly runtime: readonly string[];
  readonly dev: readonly string[];
}

type Place =
  | { readonly kind: "platform"; readonly name: string }
  | { readonly kind: "game"; readonly id: string; readonly part: string }
  | { readonly kind: "app"; readonly name: string }
  | { readonly kind: "other" };

export function placeOf(dir: string): Place {
  const parts = dir.split("/");
  if (parts.length === 2 && parts[0] === "packages") return { kind: "platform", name: parts[1] ?? "" };
  if (parts.length === 2 && parts[0] === "apps") return { kind: "app", name: parts[1] ?? "" };
  if (parts.length === 3 && parts[0] === "games") return { kind: "game", id: parts[1] ?? "", part: parts[2] ?? "" };
  return { kind: "other" };
}

const isGame = (p: Place, part?: string) => p.kind === "game" && (part === undefined || p.part === part);
const isPlatform = (p: Place, name: (n: string) => boolean) => p.kind === "platform" && name(p.name);
const SIM_PARTS = new Set(["core", "definition", "client"]);

/**
 * Every workspace package `from` reaches: its own runtime and dev dependencies, then runtime
 * dependencies onward, not entering a package `stop` holds for.
 */
function reachable(
  from: WorkspacePackage,
  byName: ReadonlyMap<string, WorkspacePackage>,
  stop: (p: WorkspacePackage) => boolean,
): WorkspacePackage[] {
  const seen = new Map<string, WorkspacePackage>();
  // The app's own dev dependencies count too: a bundler (esbuild, Vite) pulls in whatever the app
  // imports, whichever field lists it. Past the first step only runtime dependencies are followed.
  const queue = [...from.runtime, ...from.dev];
  for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
    const next = byName.get(name);
    if (next === undefined || seen.has(name)) continue;
    seen.set(name, next);
    if (!stop(next)) queue.push(...next.runtime);
  }
  return [...seen.values()];
}

/** Every boundary the workspace breaks, as sentences; empty when it keeps them all. */
export function checkBoundaries(packages: readonly WorkspacePackage[]): string[] {
  const byName = new Map(packages.map((p) => [p.name, p]));
  const problems: string[] = [];

  for (const pkg of packages) {
    const from = placeOf(pkg.dir);
    const deps = [
      ...pkg.runtime.map((name) => ({ name, dev: false })),
      ...pkg.dev.map((name) => ({ name, dev: true })),
    ];
    for (const { name, dev } of deps) {
      const target = byName.get(name);
      if (target === undefined) continue;
      const to = placeOf(target.dir);
      const refuse = (why: string) => problems.push(`${pkg.name} (${pkg.dir}) depends on ${name}: ${why}`);

      if (from.kind === "platform" && (to.kind === "game" || to.kind === "app")) {
        refuse("the platform never depends on a game or an app");
      }
      if (from.kind === "game") {
        if (to.kind === "app" || isPlatform(to, (n) => n === "room-server" || n.startsWith("transport-"))) {
          refuse("a game never depends on an app, the room server or a transport");
        }
        if (from.part === "manifest" && to.kind === "game" && SIM_PARTS.has(to.part)) {
          refuse("a manifest never depends on a game's core, definition or client");
        }
        if (from.part === "manifest" && isPlatform(to, (n) => n.startsWith("sync-"))) {
          refuse("a manifest never depends on a sync kit");
        }
        if (from.part === "core" && to.kind === "game" && to.id === from.id && to.part !== "core") {
          refuse("a game's core never depends on its manifest, definition or client");
        }
      }
      if (isGame(to, "levels")) {
        refuse("a game's levels package is an authoring tool (the Tiled converter): nothing depends on it");
      }
      if (isPlatform(to, (n) => n === "transport-webrtc")) {
        const realtime = from.kind === "app" && from.name === "room-server-realtime";
        const botsTest = from.kind === "app" && from.name === "bots" && dev;
        if (!realtime && !botsTest) refuse("only apps/room-server-realtime (and the bots' tests) use transport-webrtc");
      }
      if (from.kind === "app" && from.name === "web" && (isGame(to, "core") || isGame(to, "definition"))) {
        refuse("the web shell imports a game's manifest and lazy client, never its core or definition");
      }
    }

    if (from.kind === "app" && from.name === "web") {
      // A game's core reaches the shell only inside its lazily loaded client chunk.
      for (const reached of reachable(pkg, byName, (p) => isGame(placeOf(p.dir), "client"))) {
        const at = placeOf(reached.dir);
        if (isGame(at, "core") || isGame(at, "definition")) {
          problems.push(`${pkg.name} reaches ${reached.name} other than through a game's client`);
        }
      }
    }
    if (from.kind === "app" && from.name === "room-server-standard") {
      for (const reached of reachable(pkg, byName, () => false)) {
        if (isGame(placeOf(reached.dir), "client")) problems.push(`${pkg.name} reaches the client ${reached.name}`);
      }
    }
  }
  return problems;
}

const names = (field: unknown): string[] => (typeof field === "object" && field !== null ? Object.keys(field) : []);

/** The workspace's packages, from the globs in `pnpm-workspace.yaml` (`dir/*` and `dir/*\/*` forms). */
export function readWorkspace(root: string): WorkspacePackage[] {
  const config: unknown = parse(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8"));
  const globs: unknown =
    typeof config === "object" && config !== null && "packages" in config ? config.packages : undefined;
  if (!Array.isArray(globs)) throw new Error("pnpm-workspace.yaml has no packages list");
  const dirs = globs.flatMap((glob: unknown) => {
    if (typeof glob !== "string") return [];
    let found = [""];
    for (const segment of glob.split("/")) {
      found = found.flatMap((dir) =>
        segment === "*"
          ? readdirSync(join(root, dir), { withFileTypes: true })
              .filter((entry) => entry.isDirectory() && entry.name !== "node_modules")
              .map((entry) => (dir === "" ? entry.name : `${dir}/${entry.name}`))
          : [dir === "" ? segment : `${dir}/${segment}`],
      );
    }
    return found;
  });
  return dirs.flatMap((dir) => {
    const file = join(root, dir, "package.json");
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return [];
    const json: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (typeof json !== "object" || json === null || !("name" in json) || typeof json.name !== "string") return [];
    const field = (key: string): unknown => (Object.hasOwn(json, key) ? Reflect.get(json, key) : undefined);
    return [
      {
        dir,
        name: json.name,
        runtime: [
          ...names(field("dependencies")),
          ...names(field("optionalDependencies")),
          ...names(field("peerDependencies")),
        ],
        dev: names(field("devDependencies")),
      },
    ];
  });
}
