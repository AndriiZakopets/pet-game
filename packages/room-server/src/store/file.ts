// File `RoomStore` for the local stack (ADR-0011 → `pnpm dev`: no Docker, Java or cloud
// credentials). One JSON file per room in a directory, read on every `get` with no cache, so the
// standard and the realtime room servers share it across processes like they share the cloud
// store. `create` opens with `wx` (fails when the file exists, so two processes never take one
// code); `put` checks the expected epoch and location, writes a temporary file and renames it, so a
// crash never leaves half a record. The check and the rename are not one atomic step across
// processes; locally two processes never write one room at the same moment (the cloud store's
// precondition is atomic).
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type RoomRecord, type RoomStore, isExpired, isVersion, withUnknownFields } from "./types.ts";

const FORMAT_VERSION = 2;
const SUFFIX = ".json";

interface FileContents {
  readonly version: typeof FORMAT_VERSION;
  readonly room: RoomRecord;
}

function isFileContents(value: unknown): value is FileContents {
  if (typeof value !== "object" || value === null || !("version" in value) || !("room" in value)) return false;
  return value.version === FORMAT_VERSION && typeof value.room === "object" && value.room !== null;
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function serialize(record: RoomRecord): string {
  const contents: FileContents = { version: FORMAT_VERSION, room: record };
  return `${JSON.stringify(contents, null, 2)}\n`;
}

let temporaries = 0;

export function fileRoomStore(directory: string): RoomStore {
  const pathOf = (code: string) => join(directory, `${code}${SUFFIX}`);

  const read = async (path: string): Promise<RoomRecord | null> => {
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (error) {
      if (hasCode(error, "ENOENT")) return null;
      throw error;
    }
    const contents: unknown = JSON.parse(text);
    if (!isFileContents(contents)) {
      throw new Error(`${path} is not a room record of version ${FORMAT_VERSION}; delete ${directory} to start empty`);
    }
    return contents.room;
  };

  return {
    create: async (record) => {
      await mkdir(directory, { recursive: true });
      try {
        await writeFile(pathOf(record.code), serialize(record), { encoding: "utf8", flag: "wx" });
        return true;
      } catch (error) {
        if (hasCode(error, "EEXIST")) return false;
        throw error;
      }
    },
    get: (code) => read(pathOf(code)),
    put: async (record, expected) => {
      const stored = await read(pathOf(record.code));
      if (stored === null || !isVersion(stored, expected)) return false;
      temporaries += 1;
      const temporary = join(directory, `${record.code}.${process.pid}.${temporaries}.tmp`);
      await writeFile(temporary, serialize(withUnknownFields(stored, record)), "utf8");
      await rename(temporary, pathOf(record.code));
      return true;
    },
    deleteExpired: async (now) => {
      let names: string[];
      try {
        names = await readdir(directory);
      } catch (error) {
        if (hasCode(error, "ENOENT")) return 0;
        throw error;
      }
      let deleted = 0;
      for (const name of names.filter((n) => n.endsWith(SUFFIX))) {
        const record = await read(join(directory, name));
        if (record === null || !isExpired(record, now)) continue;
        await rm(join(directory, name), { force: true });
        deleted += 1;
      }
      return deleted;
    },
  };
}
