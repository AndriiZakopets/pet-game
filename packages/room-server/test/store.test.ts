// The `RoomStore` contract (ADR-0007 → Room record store, `RoomHandoff`), run against every
// adapter: memory, file, Firestore through a fake of its REST API, and the Firestore emulator when
// FIRESTORE_EMULATOR_HOST is set (for example `npx firebase-tools emulators:start --only firestore`).
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  RECORD_TTL_MS,
  type RoomRecord,
  type RoomStore,
  fileRoomStore,
  firestoreRoomStore,
  memoryRoomStore,
} from "../src/index.ts";
import { fakeFirestore } from "./fake-firestore.ts";

const T0 = Date.UTC(2026, 11, 10, 12);
const HERE = {
  pool: "standard",
  hostUrl: "https://b-1---room-standard-1.europe-central2.run.app",
  build: "1",
} as const;
const THERE = { pool: "realtime", hostUrl: "https://rt.nonprod.game.snailz3.com/b/2", build: "2" } as const;

let codes = 0;
function record(overrides: Partial<RoomRecord> = {}): RoomRecord {
  codes += 1;
  return {
    code: `c${process.pid}-${codes}-${randomUUID().slice(0, 4)}`,
    gameId: "probe-realtime",
    status: "lobby",
    limits: { maxPlayers: 4, seatHoldMs: 30_000 },
    hostId: "p1",
    members: [
      { playerId: "p1", nickname: "Оля", tokenHash: "h1", seat: 0, lastSeat: 0, joinedAt: T0, seatedAt: T0 },
      { playerId: "p2", nickname: "Andrii", tokenHash: "h2", seat: null, lastSeat: 1, joinedAt: T0, seatedAt: null },
    ],
    location: HERE,
    createdAt: T0,
    lastActivityAt: T0,
    closedAt: null,
    epoch: 0,
    ...overrides,
  };
}

const directories: string[] = [];
afterAll(async () => {
  for (const d of directories) await rm(d, { recursive: true, force: true });
});

const emulator = process.env["FIRESTORE_EMULATOR_HOST"];

const adapters: [string, () => Promise<RoomStore>][] = [
  ["memory", async () => memoryRoomStore()],
  [
    "file",
    async () => {
      const directory = await mkdtemp(join(tmpdir(), "rooms-"));
      directories.push(directory);
      return fileRoomStore(directory);
    },
  ],
  [
    "Firestore (fake REST)",
    async () =>
      firestoreRoomStore({
        projectId: "p",
        lineage: "ci",
        endpoint: "https://firestore.googleapis.com",
        token: async () => "token",
        fetch: fakeFirestore().fetch,
      }),
  ],
];
if (emulator !== undefined) {
  adapters.push([
    "Firestore (emulator)",
    async () =>
      firestoreRoomStore({
        projectId: "demo-pet-game",
        lineage: `ci-${randomUUID()}`,
        endpoint: `http://${emulator}`,
        token: async () => null,
      }),
  ]);
}

describe.each(adapters)("RoomStore contract: %s", (_name, make) => {
  it("creates a record once: a held code is never issued again", async () => {
    const store = await make();
    const r = record();
    expect(await store.create(r)).toBe(true);
    expect(await store.create({ ...r, gameId: "other" })).toBe(false);
    expect(await store.get(r.code)).toEqual(r);
    expect(await store.get("missing")).toBeNull();
  });

  it("replaces a record only while it still has the epoch and location the writer expects", async () => {
    const store = await make();
    const r = record();
    await store.create(r);
    const joined = { ...r, lastActivityAt: T0 + 1 };
    expect(await store.put(joined, r)).toBe(true);
    expect(await store.get(r.code)).toEqual(joined);

    // A hand-off moves the room on with the next epoch.
    const handedOff = { ...joined, status: "starting" as const, location: THERE, epoch: 1 };
    expect(await store.put(handedOff, joined)).toBe(true);

    // The old holder is stale now: its write is refused and changes nothing.
    expect(await store.put({ ...joined, lastActivityAt: T0 + 2 }, joined)).toBe(false);
    expect(await store.get(r.code)).toEqual(handedOff);
    // So is a writer that expects the right epoch at another location.
    expect(await store.put(handedOff, { epoch: 1, location: HERE })).toBe(false);
    // The new holder writes on.
    expect(await store.put({ ...handedOff, status: "inGame" }, handedOff)).toBe(true);
  });

  it("keeps fields a newer build added when this build writes the record back (live-compatibility rule 6)", async () => {
    const store = await make();
    const base = record();
    // What build N+1 wrote: a new top-level field, a new location field, a new member field.
    const added = { handoff: { toBuild: "3", epoch: 1 } };
    const newer = {
      ...base,
      ...added,
      location: { ...base.location, instance: "i-9" },
      members: base.members.map((m) => ({ ...m, color: "teal" })),
    };
    expect(await store.create(newer)).toBe(true);
    expect(await store.get(base.code)).toEqual(newer);
    // Build N knows none of them; its write keeps them.
    expect(await store.put({ ...base, lastActivityAt: T0 + 3 }, base)).toBe(true);
    expect(await store.get(base.code)).toEqual({ ...newer, lastActivityAt: T0 + 3 });
  });

  it("stores a moved game's snapshot, and a record without one (an older build's) reads back as written", async () => {
    const store = await make();
    const older = record({ status: "inGame" }); // no `snapshot` field: written before #142
    expect(await store.create(older)).toBe(true);
    expect(await store.get(older.code)).toEqual(older);
    const snapshot = { simVersion: 1, tick: 2_560, seats: [0, 3], state: "AAEC/w==" };
    const moved = { ...older, location: THERE, epoch: 1, snapshot };
    expect(await store.put(moved, older)).toBe(true);
    expect(await store.get(older.code)).toEqual(moved);
    // The next ordinary write clears it.
    expect(await store.put({ ...moved, snapshot: null }, moved)).toBe(true);
    expect(await store.get(older.code)).toMatchObject({ snapshot: null });
  });

  it("refuses a put for a record that does not exist", async () => {
    const store = await make();
    const r = record();
    expect(await store.put(r, r)).toBe(false);
    expect(await store.get(r.code)).toBeNull();
  });

  it("keeps a closed record, with every field, until it expires", async () => {
    const store = await make();
    const r = record();
    await store.create(r);
    const closed = { ...r, status: "closed" as const, closedAt: T0 + 5 };
    expect(await store.put(closed, r)).toBe(true);
    expect(await store.get(r.code)).toEqual(closed);
    expect(await store.create(r)).toBe(false);
  });
});

function setup() {
  const fake = fakeFirestore();
  const tokens: string[] = [];
  const store = firestoreRoomStore({
    projectId: "snailz3-game-nonprod",
    lineage: "pr-7",
    endpoint: "https://firestore.googleapis.com",
    token: async () => {
      tokens.push("t");
      return "secret";
    },
    fetch: fake.fetch,
  });
  return { fake, store, tokens };
}

describe("Firestore RoomStore over REST", () => {
  it("keeps rooms at lineages/{lineage}/rooms/{code}, with expireAt as a timestamp once closed", async () => {
    const { fake, store } = setup();
    const r = record();
    await store.create(r);
    const name = `projects/snailz3-game-nonprod/databases/(default)/documents/lineages/pr-7/rooms/${r.code}`;
    expect(fake.documents.has(name)).toBe(true);
    expect(fake.documents.get(name)?.fields).not.toHaveProperty("expireAt");
    await store.put({ ...r, status: "closed", closedAt: T0 }, r);
    expect(fake.documents.get(name)?.fields).toMatchObject({
      expireAt: { timestampValue: new Date(T0 + RECORD_TTL_MS).toISOString() },
      epoch: { integerValue: "0" },
    });
  });

  it("writes with the version it read, and reads again when another writer got in between", async () => {
    const { fake, store } = setup();
    const r = record();
    await store.create(r);
    // Same epoch and location, other content: the precondition fails once, the second try passes.
    fake.beforeNextCommit(() => {
      const [name, document] = [...fake.documents.entries()][0] ?? [];
      if (name !== undefined && document !== undefined)
        fake.documents.set(name, { ...document, updateTime: "2026-12-10T01:00:00Z" });
    });
    expect(await store.put({ ...r, lastActivityAt: T0 + 9 }, r)).toBe(true);
    expect(fake.requests.filter((l) => l.endsWith(":commit"))).toHaveLength(2);
    expect((await store.get(r.code))?.lastActivityAt).toBe(T0 + 9);
  });

  it("gives up as stale when a claim lands between its read and its write", async () => {
    const { fake, store } = setup();
    const r = record();
    await store.create(r);
    const claimed = { ...r, location: THERE, epoch: 1 };
    fake.beforeNextCommit(() => store.put(claimed, r));
    expect(await store.put({ ...r, lastActivityAt: T0 + 1 }, r)).toBe(false);
    expect(await store.get(r.code)).toEqual(claimed);
  });

  it("sends the access token and refuses a malformed document", async () => {
    const { fake, store, tokens } = setup();
    const r = record();
    await store.create(r);
    expect(tokens.length).toBeGreaterThan(0);
    const [name] = [...fake.documents.keys()];
    if (name === undefined) throw new Error("no document");
    fake.documents.set(name, { fields: { code: { stringValue: r.code } }, updateTime: "x" });
    await expect(store.get(r.code)).rejects.toThrow(/expected|Invalid|invalid/);
  });

  it("throws on any other error, so the server logs it", async () => {
    const store = firestoreRoomStore({
      projectId: "p",
      lineage: "l",
      endpoint: "https://firestore.googleapis.com",
      token: async () => null,
      fetch: async () => Response.json({ error: { status: "PERMISSION_DENIED" } }, { status: 403 }),
    });
    const r = record();
    await expect(store.create(r)).rejects.toThrow(/403/);
    await expect(store.get(r.code)).rejects.toThrow(/403/);
  });
});
