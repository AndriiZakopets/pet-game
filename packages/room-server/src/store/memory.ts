import { type RoomRecord, type RoomStore, isExpired, isVersion, withUnknownFields } from "./types.ts";

/** In-memory `RoomStore`: tests and single-process runs (`--store=memory`). */
export function memoryRoomStore(): RoomStore {
  const records = new Map<string, RoomRecord>();
  return {
    create: async (record) => {
      if (records.has(record.code)) return false;
      records.set(record.code, record);
      return true;
    },
    get: async (code) => records.get(code) ?? null,
    put: async (record, expected) => {
      const stored = records.get(record.code);
      if (stored === undefined || !isVersion(stored, expected)) return false;
      records.set(record.code, withUnknownFields(stored, record));
      return true;
    },
    deleteExpired: async (now) => {
      let deleted = 0;
      for (const [code, record] of records) {
        if (isExpired(record, now)) {
          records.delete(code);
          deleted++;
        }
      }
      return deleted;
    },
  };
}
