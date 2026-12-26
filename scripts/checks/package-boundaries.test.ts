import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type WorkspacePackage, checkBoundaries, placeOf, readWorkspace } from "./package-boundaries.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

const pkg = (dir: string, runtime: string[] = [], dev: string[] = []): WorkspacePackage => ({
  dir,
  name: `@pet-game/${dir.replaceAll("/", "-")}`,
  runtime: runtime.map((d) => `@pet-game/${d.replaceAll("/", "-")}`),
  dev: dev.map((d) => `@pet-game/${d.replaceAll("/", "-")}`),
});

/** A workspace that keeps every boundary: the shape of the real one, with one game. */
const GOOD = [
  pkg("packages/game-contract"),
  pkg("packages/room-core"),
  pkg("packages/room-server", ["packages/game-contract", "packages/room-core", "packages/transport-ws"]),
  pkg("packages/sync-realtime", ["packages/game-contract"]),
  pkg("packages/transport-ws"),
  pkg("packages/transport-webrtc"),
  pkg("games/g/core"),
  pkg("games/g/levels", ["games/g/core"]),
  pkg("games/g/manifest", ["packages/game-contract"]),
  pkg("games/g/definition", ["games/g/core", "games/g/manifest", "packages/sync-realtime"]),
  pkg("games/g/client", ["games/g/core", "games/g/definition", "games/g/manifest", "packages/sync-realtime"]),
  pkg("apps/web", ["games/g/manifest", "games/g/client", "packages/room-core"], ["packages/sync-realtime"]),
  pkg("apps/room-server-standard", ["games/g/manifest", "packages/room-server"]),
  pkg("apps/room-server-realtime", ["games/g/definition", "packages/room-server", "packages/transport-webrtc"]),
  pkg("apps/bots", ["games/g/definition"], ["packages/transport-webrtc"]),
];

/** `GOOD` with `dir`'s package given `runtime` and `dev` dependencies on top of its own. */
function withDeps(dir: string, runtime: string[], dev: string[] = []): WorkspacePackage[] {
  return GOOD.map((p) => {
    if (p.dir !== dir) return p;
    const extra = pkg(dir, runtime, dev);
    return { ...p, runtime: [...p.runtime, ...extra.runtime], dev: [...p.dev, ...extra.dev] };
  });
}

describe("checkBoundaries", () => {
  it("passes a workspace that keeps every boundary", () => {
    expect(checkBoundaries(GOOD)).toEqual([]);
  });

  it.each([
    ["packages/room-core", ["games/g/manifest"]],
    ["packages/room-server", ["games/g/core"]],
    ["packages/game-contract", ["apps/web"]],
  ])("fails the platform package %s depending on %s", (dir, deps) => {
    expect(checkBoundaries(withDeps(dir, deps))).toContainEqual(
      expect.stringContaining("the platform never depends on a game or an app"),
    );
  });

  it("fails a platform package's test depending on a game", () => {
    expect(checkBoundaries(withDeps("packages/room-server", [], ["games/g/manifest"]))).toHaveLength(1);
  });

  it.each(["core", "definition", "client"])("fails a manifest depending on a game's %s", (part) => {
    const problems = checkBoundaries(withDeps("games/g/manifest", [`games/g/${part}`]));
    expect(problems).toContainEqual(expect.stringContaining("a manifest never depends on a game's core"));
  });

  it("fails a manifest depending on a sync kit", () => {
    expect(checkBoundaries(withDeps("games/g/manifest", ["packages/sync-realtime"]))).toEqual([
      expect.stringContaining("a manifest never depends on a sync kit"),
    ]);
  });

  it("fails a core depending on its own manifest, and a game depending on the room server or an app", () => {
    expect(checkBoundaries(withDeps("games/g/core", ["games/g/manifest"]))).toEqual([
      expect.stringContaining("a game's core never depends on its manifest"),
    ]);
    expect(checkBoundaries(withDeps("games/g/definition", ["packages/room-server", "apps/web"]))).toHaveLength(2);
  });

  it.each([
    ["games/g/core"],
    ["games/g/definition"],
    ["games/g/client"],
    ["games/g/manifest"],
    ["apps/web"],
    ["apps/room-server-standard"],
    ["packages/room-core"],
  ])("fails %s depending on a game's levels, the authoring tools that no bundle may hold", (dir) => {
    expect(checkBoundaries(withDeps(dir, ["games/g/levels"]))).toContainEqual(
      expect.stringContaining("a game's levels package is an authoring tool"),
    );
  });

  it("lets a game's levels package depend on its core", () => {
    expect(checkBoundaries(GOOD.filter((p) => p.dir === "games/g/levels" || p.dir === "games/g/core"))).toEqual([]);
  });

  it("fails transport-webrtc outside the realtime server and the bots' tests", () => {
    expect(checkBoundaries(withDeps("apps/bots", ["packages/transport-webrtc"]))).toEqual([
      expect.stringContaining("only apps/room-server-realtime"),
    ]);
    expect(checkBoundaries(withDeps("apps/room-server-standard", ["packages/transport-webrtc"]))).toHaveLength(1);
  });

  it("fails the web shell depending on a game's definition or core, directly or through a manifest", () => {
    expect(checkBoundaries(withDeps("apps/web", ["games/g/definition"]))).toEqual([
      expect.stringContaining("never its core or definition"),
      "@pet-game/apps-web reaches @pet-game/games-g-definition other than through a game's client",
      "@pet-game/apps-web reaches @pet-game/games-g-core other than through a game's client",
    ]);
    expect(checkBoundaries(withDeps("apps/web", [], ["games/g/core"]))).toEqual([
      expect.stringContaining("never its core or definition"),
      "@pet-game/apps-web reaches @pet-game/games-g-core other than through a game's client",
    ]);
    // A platform package the shell uses that pulled a core in would break the platform rule too.
    const leaky = withDeps("packages/room-core", ["games/g/core"]);
    expect(checkBoundaries(leaky)).toContain(
      "@pet-game/apps-web reaches @pet-game/games-g-core other than through a game's client",
    );
  });

  it("fails the standard room server reaching a client, directly or through another package", () => {
    expect(checkBoundaries(withDeps("apps/room-server-standard", ["games/g/client"]))).toEqual([
      "@pet-game/apps-room-server-standard reaches the client @pet-game/games-g-client",
    ]);
    const throughManifest = withDeps("games/g/manifest", ["games/g/client"]);
    expect(checkBoundaries(throughManifest)).toContain(
      "@pet-game/apps-room-server-standard reaches the client @pet-game/games-g-client",
    );
  });
});

describe("checkBoundaries on dev dependencies", () => {
  it("fails the standard room server with a client in its dev dependencies, which its bundle would pull in", () => {
    expect(checkBoundaries(withDeps("apps/room-server-standard", [], ["games/g/client"]))).toEqual([
      "@pet-game/apps-room-server-standard reaches the client @pet-game/games-g-client",
    ]);
  });

  it("fails the web shell reaching a definition through a package in its dev dependencies", () => {
    // The shell lists a (broken) game's manifest under devDependencies only; that manifest depends on the definition.
    const workspace = withDeps("games/g/manifest", ["games/g/definition"]).map((p) =>
      p.dir === "apps/web" ? { ...p, runtime: [], dev: ["@pet-game/games-g-manifest"] } : p,
    );
    expect(checkBoundaries(workspace)).toContain(
      "@pet-game/apps-web reaches @pet-game/games-g-definition other than through a game's client",
    );
  });
});

describe("readWorkspace", () => {
  it("counts optional and peer dependencies as runtime ones", () => {
    const dir = mkdtempSync(join(tmpdir(), "boundaries-"));
    try {
      writeFileSync(join(dir, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n");
      mkdirSync(join(dir, "apps/a"), { recursive: true });
      writeFileSync(
        join(dir, "apps/a/package.json"),
        JSON.stringify({
          name: "a",
          dependencies: { b: "1" },
          optionalDependencies: { c: "1" },
          peerDependencies: { d: "1" },
          devDependencies: { e: "1" },
        }),
      );
      expect(readWorkspace(dir)).toEqual([{ dir: "apps/a", name: "a", runtime: ["b", "c", "d"], dev: ["e"] }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("placeOf", () => {
  it("classifies packages by folder", () => {
    expect(placeOf("packages/room-core")).toEqual({ kind: "platform", name: "room-core" });
    expect(placeOf("games/hurtom/core")).toEqual({ kind: "game", id: "hurtom", part: "core" });
    expect(placeOf("apps/web")).toEqual({ kind: "app", name: "web" });
    expect(placeOf("scripts")).toEqual({ kind: "other" });
  });
});

describe("the repository's workspace", () => {
  const workspace = readWorkspace(root);

  it("is read whole: every platform package, app and game part", () => {
    const dirs = workspace.map((p) => p.dir);
    for (const dir of ["packages/game-contract", "apps/web", "games/probe/manifest", "scripts"]) {
      expect(dirs).toContain(dir);
    }
  });

  it("keeps every package boundary", () => {
    expect(checkBoundaries(workspace)).toEqual([]);
  });
});
