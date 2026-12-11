// The release manifest edits that release.yml and ci.yml run (ADR-0007 → Releases, drain and
// lineages). The edits and decisions are pure, in @pet-game/release-manifest (core/edit.ts); this
// file reads and writes the files, and every manifest it writes parses (parseManifest). The
// workflows move the files to and from the bucket with `gcloud storage cp --if-generation-match`.
//
//   node scripts/release/manifest.ts init <lineage>                    print an empty manifest
//   node scripts/release/manifest.ts candidate <file> <deployable> --commit=<sha> --build=<id> [--image=<ref@digest>] [--url=<url>] [--archive=<gs://…>] [--carried=<gs://…,…>] [--sim-versions=<{"game":n}>]
//   node scripts/release/manifest.ts carried <file> <archive>          print the archives a new web release carries the assets of
//   node scripts/release/manifest.ts promote <file> <commit>           candidates become the builds; the lineage released <commit>
//   node scripts/release/manifest.ts drop-candidates <file>            rollback scenario A
//   node scripts/release/manifest.ts candidates <file>                 print `<deployable> <build>` per candidate (a left-over release)
//   node scripts/release/manifest.ts changed <production> <staging>    print the deployables a promotion deploys
//   node scripts/release/manifest.ts promotable <staging> <tag commit> <parent commit>
//   node scripts/release/manifest.ts get <file> <deployable> <field>   print one field of an entry ("" when missing; simVersions as JSON)
//   node scripts/release/manifest.ts commit <file>                     print the commit the lineage last released
//   node scripts/release/manifest.ts retired-tags <keep builds, comma-separated> <tag>…   print the Cloud Run tags to remove
//   node scripts/release/manifest.ts held <file>                       print `<deployable> <build> <failed|unjudged>` per Form B hold on a build the lineage runs
//   node scripts/release/manifest.ts form-b <file> <passed|failed|unjudged> <commit> [<deployable>=<build>…]   record Form B on those builds
//
// `--sim-versions` is what the realtime build's own image prints (`deploy.sh sim-versions`), or, when
// production promotes staging's build, staging's entry for that build: a candidate gets it only from
// its own build, and `promote` replaces the entry with the candidate, so an older entry or a rollback
// target never gains one (a build from before #142 never receives a room in a game).
//
// `form-b` is what tests/release/src/form-b.ts writes: `unjudged` on a release's room-server builds
// before the release, then `passed` or `failed`. A failed or unjudged build makes `promotable`
// refuse while staging still runs it; a pass lifts only the builds it names.
import { readFileSync, writeFileSync } from "node:fs";
import {
  DEPLOYABLES,
  type Deployable,
  activeHolds,
  type Release,
  type ReleaseManifest,
  carriedArchives,
  changedDeployables,
  dropCandidates,
  emptyManifest,
  parseManifest,
  promotable,
  markReleased,
  pendingCandidates,
  promoteCandidates,
  retiredTags,
  withCandidate,
  withFormB,
} from "@pet-game/release-manifest";

export interface Io {
  readonly read: (path: string) => string;
  readonly write: (path: string, text: string) => void;
  readonly out: (line: string) => void;
}

export const USAGE =
  "usage: manifest.ts init <lineage> | candidate <file> <deployable> --commit= --build= [--image=] [--url=] [--archive=] [--carried=] [--sim-versions=] | carried <file> <archive> | promote <file> <commit> | drop-candidates <file> | changed <production> <staging> | promotable <staging> <tag commit> <parent commit> | get <file> <deployable> <field> | commit <file> | held <file> | retired-tags <keep,…> <tag>… | form-b <file> <passed|failed|unjudged> <commit> [<deployable>=<build>…]";

function usage(): never {
  throw new Error(USAGE);
}

function deployable(name: string | undefined): Deployable {
  const found = DEPLOYABLES.find((d) => d === name);
  if (found === undefined) throw new Error(`unknown deployable ${String(name)}; one of ${DEPLOYABLES.join(", ")}`);
  return found;
}

function serialize(manifest: ReleaseManifest): string {
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  parseManifest(text); // never write a manifest a room server would refuse
  return text;
}

/** `--sim-versions`: a JSON object of game id → simVersion; `parseManifest` checks the numbers. */
function simVersionsFrom(text: string): Record<string, number> {
  const value: unknown = JSON.parse(text);
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error(`invalid --sim-versions=${text}: not a JSON object`);
  const versions: Record<string, number> = {};
  for (const [game, version] of Object.entries(value)) {
    if (typeof version !== "number") throw new Error(`invalid --sim-versions=${text}: ${game} is not a number`);
    versions[game] = version;
  }
  return versions;
}

function releaseFrom(flags: readonly string[]): Release {
  const values = new Map<string, string>();
  for (const flag of flags) {
    const match = /^--(commit|build|image|url|archive|carried|sim-versions)=(.+)$/.exec(flag);
    if (match?.[1] === undefined || match[2] === undefined) throw new Error(`unknown argument ${flag}\n${USAGE}`);
    values.set(match[1], match[2]);
  }
  const commit = values.get("commit");
  const build = values.get("build");
  if (commit === undefined || build === undefined) throw new Error(`--commit and --build are required\n${USAGE}`);
  const optional = (name: "image" | "url" | "archive") => {
    const value = values.get(name);
    return value === undefined ? {} : { [name]: value };
  };
  const carried = values
    .get("carried")
    ?.split(",")
    .filter((a) => a !== "");
  const simVersions = values.get("sim-versions");
  return {
    commit,
    build,
    ...(simVersions === undefined ? {} : { simVersions: simVersionsFrom(simVersions) }),
    ...optional("image"),
    ...optional("url"),
    ...optional("archive"),
    ...(carried === undefined || carried.length === 0 ? {} : { carried }),
  };
}

/** Runs one command; returns the exit code. */
export function run(argv: readonly string[], io: Io): number {
  const [command, file, ...rest] = argv;
  if (file === undefined) usage();
  const load = (path: string) => parseManifest(io.read(path));
  switch (command) {
    case "init":
      io.out(serialize(emptyManifest(file)).trimEnd());
      return 0;
    case "candidate": {
      const [name, ...flags] = rest;
      io.write(file, serialize(withCandidate(load(file), deployable(name), releaseFrom(flags))));
      return 0;
    }
    case "carried": {
      const [archive] = rest;
      if (archive === undefined) usage();
      io.out(carriedArchives(load(file).deployables.web, archive).join(" "));
      return 0;
    }
    case "promote": {
      const [commit] = rest;
      if (commit === undefined) usage();
      io.write(file, serialize(markReleased(promoteCandidates(load(file)), commit)));
      return 0;
    }
    case "candidates":
      for (const line of pendingCandidates(load(file))) io.out(line);
      return 0;
    case "drop-candidates":
      io.write(file, serialize(dropCandidates(load(file))));
      return 0;
    case "changed": {
      const [staging] = rest;
      if (staging === undefined) usage();
      io.out(changedDeployables(load(file), load(staging)).join(" "));
      return 0;
    }
    case "promotable": {
      const [commit, parent] = rest;
      if (commit === undefined || parent === undefined) usage();
      const verdict = promotable(load(file), { commit, parent });
      io.out(verdict.ok ? "staging passed at the tag commit or its parent" : verdict.reason);
      return verdict.ok ? 0 : 1;
    }
    case "get": {
      const [name, field] = rest;
      if (field === "simVersions") {
        const versions = load(file).deployables[deployable(name)]?.simVersions;
        io.out(versions === undefined ? "" : JSON.stringify(versions));
        return 0;
      }
      const fields = ["commit", "build", "image", "url", "archive"] as const;
      const key = fields.find((f) => f === field);
      if (key === undefined) usage();
      io.out(load(file).deployables[deployable(name)]?.[key] ?? "");
      return 0;
    }
    case "commit":
      io.out(load(file).commit ?? "");
      return 0;
    case "held":
      for (const h of activeHolds(load(file))) io.out(`${h.deployable} ${h.build} ${h.why}`);
      return 0;
    case "form-b": {
      const [verdict, commit, ...pairs] = rest;
      const result = (["passed", "failed", "unjudged"] as const).find((v) => v === verdict);
      if (result === undefined || commit === undefined) usage();
      const builds: Partial<Record<Deployable, string>> = {};
      for (const pair of pairs) {
        const [name, build] = pair.split("=");
        if (build === undefined) usage();
        builds[deployable(name)] = build;
      }
      io.write(file, serialize(withFormB(load(file), { commit, result, builds })));
      return 0;
    }
    case "retired-tags":
      io.out(retiredTags(rest, file.split(",")).join(","));
      return 0;
    default:
      return usage();
  }
}

if (import.meta.main) {
  try {
    process.exitCode = run(process.argv.slice(2), {
      read: (path) => readFileSync(path, "utf8"),
      write: (path, text) => writeFileSync(path, text),
      out: (line) => console.log(line),
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
