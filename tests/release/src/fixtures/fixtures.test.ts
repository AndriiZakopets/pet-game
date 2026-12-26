// Layer 1 of the protocol N-1 compatibility test (ADR-0011): every committed version's golden
// fixtures against this build's decoders and encoders, and the fixtures themselves frozen.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { SIM_VERSION, hashSquares } from "@pet-game/probe-core";
import { decodeSquares, encodeSquares } from "@pet-game/probe-definition";
import { MIN_PROTOCOL_VERSION, PROTOCOL_VERSION, type ServerMessage } from "@pet-game/room-protocol";
import { parseClientMessage, roomRecordSchema } from "@pet-game/room-server";
import { decodeGameMessage, encodeGameMessage } from "@pet-game/sync-realtime";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CURRENT, protocolFiles, sha256, snapshotFiles } from "./format.ts";

const FIXTURES = resolve(import.meta.dirname, "../../fixtures");
const read = (path: string) => readFileSync(join(FIXTURES, path), "utf8");
const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));

/** Every server message type this build's clients handle: the type checker keeps it equal to the union. */
const SERVER_TYPES = {
  welcome: true,
  reject: true,
  room: true,
  error: true,
  removed: true,
  migrate: true,
  realtime: true,
  rtc: true,
} as const satisfies Record<ServerMessage["type"], true>;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : [relative(FIXTURES, join(dir, entry.name)).replaceAll("\\", "/")],
  );
}

/** The version directories of one kind (`protocol` or `snapshot`), oldest first. */
function versions(kind: string): number[] {
  return readdirSync(join(FIXTURES, kind))
    .map((name) => Number(/^v(\d+)$/.exec(name)?.[1]))
    .filter((v) => Number.isInteger(v))
    .toSorted((a, b) => a - b);
}

// The fixture files' shapes: a malformed file fails here, not as a confusing mismatch later.
const releasedSchema = z.record(z.string(), z.string());
const controlSchema = z.object({ client: z.array(z.string()), server: z.array(z.string()) });
const typedSchema = z.looseObject({ type: z.string() });
const gameSchema = z.array(
  z.object({ bytes: z.string(), message: z.looseObject({ type: z.string(), state: z.string().optional() }) }),
);
const recordsSchema = z.record(z.string(), z.unknown());
const stateSchema = z.object({
  simVersion: z.number(),
  tick: z.number(),
  bytes: z.string(),
  hash: z.number(),
  state: z.unknown(),
});
const load = <T>(schema: z.ZodType<T>, path: string): T => schema.parse(JSON.parse(read(path)));

describe("golden fixtures", () => {
  it("are frozen: every file is in released.json with its SHA-256, and every listed file exists", () => {
    const released = load(releasedSchema, "released.json");
    const present = files(FIXTURES).filter((f) => f !== "released.json");
    expect(present.toSorted()).toEqual(Object.keys(released).toSorted());
    for (const file of present) expect({ file, sha256: sha256(read(file)) }).toEqual({ file, sha256: released[file] });
  });

  it("exist for every protocol version this build accepts (N and N-1) and for the current simVersion", () => {
    for (let v = MIN_PROTOCOL_VERSION; v <= PROTOCOL_VERSION; v += 1)
      expect({ dir: `protocol/v${v}`, exists: existsSync(join(FIXTURES, `protocol/v${v}`)) }).toEqual({
        dir: `protocol/v${v}`,
        exists: true,
      });
    expect({ dir: CURRENT.snapshot, exists: existsSync(join(FIXTURES, CURRENT.snapshot)) }).toEqual({
      dir: CURRENT.snapshot,
      exists: true,
    });
  });

  it("of the current versions are what this build writes, byte for byte", () => {
    for (const [dir, expected] of [
      [CURRENT.protocol, protocolFiles()],
      [CURRENT.snapshot, snapshotFiles()],
    ] as const)
      for (const [name, text] of Object.entries(expected))
        expect({ file: `${dir}/${name}`, text: read(`${dir}/${name}`) }).toEqual({ file: `${dir}/${name}`, text });
  });

  describe.each(versions("protocol").filter((v) => v >= MIN_PROTOCOL_VERSION))("protocol v%i", (version) => {
    it("control channel: the room server accepts every client message; every server message is one the clients handle", () => {
      const control = load(controlSchema, `protocol/v${version}/control.json`);
      for (const text of control.client) {
        const parsed = parseClientMessage(text);
        expect({ text, parsed }).toEqual({ text, parsed: { ok: true, message: JSON.parse(text) } });
      }
      for (const text of control.server) {
        const message = typedSchema.parse(JSON.parse(text));
        expect({ text, handled: Object.hasOwn(SERVER_TYPES, message.type) }).toEqual({ text, handled: true });
      }
    });

    it("game channel: every message decodes to the fixture's, and encodes back to the same bytes", () => {
      // Each version reads and writes its own messages (the game channel's version is the connection's).
      const game = load(gameSchema, `protocol/v${version}/game.json`);
      for (const { bytes: encoded, message } of game) {
        const expected = message.state === undefined ? message : { ...message, state: bytes(message.state) };
        const decoded = decodeGameMessage(bytes(encoded), version);
        if (decoded === null) throw new Error(`${message.type}: does not decode`);
        expect(decoded).toEqual(expected);
        expect(Buffer.from(encodeGameMessage(decoded, version)).toString("base64")).toBe(encoded);
      }
    });
  });

  describe.each(versions("snapshot"))("snapshot v%i", (version) => {
    it("room records: this build reads both, keeping every field", () => {
      const records = load(recordsSchema, `snapshot/v${version}/record.json`);
      for (const [name, record] of Object.entries(records))
        expect({ name, parsed: roomRecordSchema.safeParse(record) }).toEqual({
          name,
          parsed: { success: true, data: record },
        });
    });

    it("probe state: decodes to the fixture's squares with its hash, and encodes back to the same bytes", () => {
      const fixture = load(stateSchema, `snapshot/v${version}/state.json`);
      // A game reads only its own simVersion's state; an older one migrates (`migrateSnapshot`, with
      // the first real game). Until then every snapshot fixture is the current simVersion's.
      expect(fixture.simVersion).toBe(SIM_VERSION);
      const decoded = decodeSquares(bytes(fixture.bytes));
      if (decoded === null) throw new Error("the state does not decode");
      expect(decoded).toEqual(fixture.state);
      expect(hashSquares(decoded)).toBe(fixture.hash);
      expect(Buffer.from(encodeSquares(decoded)).toString("base64")).toBe(fixture.bytes);
    });
  });
});
