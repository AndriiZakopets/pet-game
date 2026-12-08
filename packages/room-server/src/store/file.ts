// File `RoomStore` for the local stack (ADR-0011 → `pnpm dev`: no Docker, Java or cloud
// credentials). One JSON file holds every record; writes are serialized and atomic (write a
// temporary file, then rename), so a crash never leaves half a file.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { type RoomRecord, type RoomStore, isExpired } from "./types.ts";

const FORMAT_VERSION = 1;

interface FileContents {
  readonly version: typeof FORMAT_VERSION;
  readonly rooms: Readonly<Record<string, RoomRecord>>;
}

function isFileContents(value: unknown): value is FileContents {
  if (typeof value !== "object" || value === null || !("version" in value) || !("rooms" in value)) return false;
  return value.version === FORMAT_VERSION && typeof value.rooms === "object" && value.rooms !== null;
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function load(path: string): Promise<Map<string, RoomRecord>> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (isMissingFile(error)) return new Map();
    throw error;
  }
  const contents: unknown = JSON.parse(text);
  if (!isFileContents(contents)) {
    throw new Error(`${path} is not a room store file of version ${FORMAT_VERSION}; delete it to start empty`);
  }
  return new Map(Object.entries(contents.rooms));
}

async function writeAtomically(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, text, "utf8");
  await rename(temporary, path);
}

export function fileRoomStore(path: string): RoomStore {
  let records: Promise<Map<string, RoomRecord>> | undefined;
  let writing: Promise<void> = Promise.resolve();
  const all = () => (records ??= load(path));

  /** Writes the current map after any write in flight; a failed write does not block later ones. */
  const save = (map: Map<string, RoomRecord>) => {
    const contents: FileContents = { version: FORMAT_VERSION, rooms: Object.fromEntries(map) };
    const text = `${JSON.stringify(contents, null, 2)}\n`;
    const next = writing.then(() => writeAtomically(path, text));
    writing = next.catch(() => {});
    return next;
  };

  return {
    create: async (record) => {
      const map = await all();
      if (map.has(record.code)) return false;
      map.set(record.code, record);
      await save(map);
      return true;
    },
    get: async (code) => (await all()).get(code) ?? null,
    put: async (record) => {
      const map = await all();
      map.set(record.code, record);
      await save(map);
    },
    deleteExpired: async (now) => {
      const map = await all();
      const expired = [...map.values()].filter((r) => isExpired(r, now));
      for (const record of expired) map.delete(record.code);
      if (expired.length > 0) await save(map);
      return expired.length;
    },
  };
}
