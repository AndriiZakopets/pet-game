import { describe, expect, it } from "vitest";
import { type Io, run } from "./manifest.ts";

const A = "a".repeat(40);
const B = "b".repeat(40);
const IMAGE = `europe-central2-docker.pkg.dev/p/releases/room-server-standard@sha256:${"0".repeat(64)}`;
const URL_2 = "https://b-2---room-standard-1.europe-central2.run.app";

const web = (n: number): string => `gs://p-releases/web/${n}.tar.gz`;

function memory(files: Record<string, string> = {}) {
  const out: string[] = [];
  const io: Io = {
    read: (path) => {
      const text = files[path];
      if (text === undefined) throw new Error(`no file ${path}`);
      return text;
    },
    write: (path, text) => {
      files[path] = text;
    },
    out: (line) => out.push(line),
  };
  return { io, files, out };
}

describe("manifest.ts", () => {
  it("takes a staging manifest through a release: init, candidate, promote", () => {
    const m = memory();
    expect(run(["init", "staging"], m.io)).toBe(0);
    m.files["s.json"] = m.out.pop() ?? "";
    expect(JSON.parse(m.files["s.json"])).toEqual({ version: 1, lineage: "staging", deployables: {} });

    run(
      [
        "candidate",
        "s.json",
        "room-server-standard",
        `--commit=${B}`,
        "--build=2",
        `--image=${IMAGE}`,
        `--url=${URL_2}`,
      ],
      m.io,
    );
    run(["get", "s.json", "room-server-standard", "url"], m.io);
    expect(m.out.pop()).toBe(URL_2);

    run(["promote", "s.json", B], m.io);
    const promoted = JSON.parse(m.files["s.json"]);
    expect(promoted.commit).toBe(B);
    expect(promoted.deployables["room-server-standard"]).toEqual({ commit: B, build: "2", image: IMAGE, url: URL_2 });
    run(["commit", "s.json"], m.io);
    expect(m.out.pop()).toBe(B);
    run(["get", "s.json", "web", "build"], m.io);
    expect(m.out.pop()).toBe("");
  });

  it("drops candidates, lists what changed and decides promotion", () => {
    const staging = { version: 1, lineage: "staging", commit: B, deployables: { web: { commit: B, build: "2" } } };
    const production = { version: 1, lineage: "production", deployables: { web: { commit: A, build: "1" } } };
    const m = memory({ "s.json": JSON.stringify(staging), "p.json": JSON.stringify(production) });

    run(["changed", "p.json", "s.json"], m.io);
    expect(m.out.pop()).toBe("web");
    expect(run(["promotable", "s.json", B, A], m.io)).toBe(0);
    expect(run(["promotable", "s.json", A, A], m.io)).toBe(1);
    expect(m.out.pop()).toMatch(/neither the tag commit/);

    run(["candidate", "s.json", "web", `--commit=${A}`, "--build=3", "--archive=gs://b/web/3.tar.gz"], m.io);
    run(["drop-candidates", "s.json"], m.io);
    expect(JSON.parse(m.files["s.json"] ?? "")).toEqual(staging);
  });

  it("carries the earlier web releases' archives and records them on the candidate", () => {
    const m = memory();
    run(["init", "staging"], m.io);
    m.files["s.json"] = m.out.pop() ?? "";
    run(["carried", "s.json", web(1)], m.io);
    expect(m.out.pop()).toBe("");
    run(["candidate", "s.json", "web", `--commit=${A}`, "--build=1", `--archive=${web(1)}`], m.io);
    run(["promote", "s.json", A], m.io);
    run(["carried", "s.json", web(2)], m.io);
    expect(m.out.pop()).toBe(web(1));
    run(
      ["candidate", "s.json", "web", `--commit=${B}`, "--build=2", `--archive=${web(2)}`, `--carried=${web(1)}`],
      m.io,
    );
    run(["promote", "s.json", B], m.io);
    run(["carried", "s.json", web(3)], m.io);
    expect(m.out.pop()).toBe(`${web(2)} ${web(1)}`);
    expect(JSON.parse(m.files["s.json"]).deployables.web.carried).toEqual([web(1)]);
  });

  it("records a realtime build's simVersions on its candidate only, and never carries them to another build", () => {
    const m = memory();
    run(["init", "staging"], m.io);
    m.files["s.json"] = m.out.pop() ?? "";
    const realtime = (build: string, ...extra: string[]) =>
      run(["candidate", "s.json", "room-server-realtime", `--commit=${A}`, `--build=${build}`, ...extra], m.io);
    const simVersions = () => {
      run(["get", "s.json", "room-server-realtime", "simVersions"], m.io);
      return m.out.pop();
    };

    realtime("1"); // a build from before #142: its image names none
    run(["promote", "s.json", A], m.io);
    expect(simVersions()).toBe("");

    realtime("2", '--sim-versions={"probe-realtime":1}');
    expect(simVersions()).toBe(""); // the entry is still build 1's
    run(["drop-candidates", "s.json"], m.io); // a failed release: build 1 stays as it was
    expect(simVersions()).toBe("");
    expect(JSON.parse(m.files["s.json"] ?? "").deployables["room-server-realtime"]).toEqual({ commit: A, build: "1" });

    realtime("3", '--sim-versions={"probe-realtime":1}');
    run(["promote", "s.json", A], m.io);
    expect(simVersions()).toBe('{"probe-realtime":1}');

    realtime("4"); // a rollback to an older build: it gets no simVersions from build 3
    run(["promote", "s.json", A], m.io);
    expect(simVersions()).toBe("");
  });

  it("records Form B on builds, and promotion refuses while staging runs one it holds", () => {
    const staging = {
      version: 1,
      lineage: "staging",
      commit: B,
      deployables: { "room-server-realtime": { commit: B, build: "2" } },
    };
    const m = memory({ "s.json": JSON.stringify(staging) });
    run(["form-b", "s.json", "unjudged", B, "room-server-realtime=2"], m.io);
    expect(run(["promotable", "s.json", B, A], m.io)).toBe(1);
    expect(m.out.pop()).toMatch(/holds room-server-realtime 2 \(unjudged\)/);
    run(["form-b", "s.json", "failed", B, "room-server-realtime=2"], m.io);
    expect(JSON.parse(m.files["s.json"] ?? "").formB).toEqual({
      commit: B,
      held: { "room-server-realtime": { build: "2", why: "failed" } },
    });
    expect(run(["promotable", "s.json", B, A], m.io)).toBe(1);
    run(["form-b", "s.json", "passed", B, "room-server-realtime=2"], m.io);
    expect(run(["promotable", "s.json", B, A], m.io)).toBe(0);
  });

  it("lists the Form B holds on builds staging runs, not on builds it replaced", () => {
    const staging = {
      version: 1,
      lineage: "staging",
      commit: B,
      deployables: {
        "room-server-standard": { commit: B, build: "8" },
        "room-server-realtime": { commit: B, build: "3" },
      },
      formB: {
        commit: B,
        held: {
          "room-server-standard": { build: "7", why: "failed" },
          "room-server-realtime": { build: "3", why: "unjudged" },
        },
      },
    };
    const m = memory({ "s.json": JSON.stringify(staging) });
    expect(run(["held", "s.json"], m.io)).toBe(0);
    expect(m.out).toEqual(["room-server-realtime 3 unjudged"]);
  });

  it("lists the tags to retire", () => {
    const m = memory();
    run(["retired-tags", "3,2", "b-3", "b-2", "b-1", "b-0"], m.io);
    expect(m.out.pop()).toBe("b-1,b-0");
  });

  it.each([
    [[], /usage/],
    [["init"], /usage/],
    [["nope", "x"], /usage/],
    [["candidate", "s.json", "api", "--commit=x"], /unknown deployable api/],
    [["candidate", "s.json", "web", "--build=1"], /--commit and --build are required/],
    [["candidate", "s.json", "web", "--color=red"], /unknown argument --color=red/],
    [["candidate", "s.json", "web", "--commit=xyz", "--build=1"], /invalid/],
    [["promote", "s.json"], /usage/],
    [["changed", "s.json"], /usage/],
    [["promotable", "s.json", A], /usage/],
    [["get", "s.json", "web", "secret"], /usage/],
    [["form-b", "s.json", "maybe", A], /usage/],
    [["form-b", "s.json", "failed", A, "api=1"], /unknown deployable api/],
    [["form-b", "s.json", "failed", A, "web"], /usage/],
    [["carried", "s.json"], /usage/],
    [["candidate", "s.json", "web", `--commit=${A}`, "--build=1", "--carried=https://x"], /invalid/],
    [["candidate", "s.json", "room-server-realtime", `--commit=${A}`, "--build=1", "--sim-versions=[1]"], /invalid/],
    [
      ["candidate", "s.json", "room-server-realtime", `--commit=${A}`, "--build=1", '--sim-versions={"g":"1"}'],
      /invalid/,
    ],
    [
      ["candidate", "s.json", "room-server-realtime", `--commit=${A}`, "--build=1", '--sim-versions={"g":1.5}'],
      /simVersions/,
    ],
  ])("refuses %j", (argv, reason) => {
    const m = memory({ "s.json": JSON.stringify({ version: 1, lineage: "staging", deployables: {} }) });
    expect(() => run(argv, m.io)).toThrow(reason);
  });
});
