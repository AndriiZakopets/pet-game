// Firestore `RoomStore` for the cloud (ADR-0007 → Room record store): one document per room at
// `lineages/{lineage}/rooms/{code}` in the project's `(default)` database, through the REST API
// with `fetch`, no SDK. A closed record carries `expireAt = closedAt + 24 h`; the TTL policy on the
// `rooms` collection group (infra/modules/room-store) deletes it, so `deleteExpired` has nothing to do.
//
// `create` uses the `documentId` create call, which fails when the document exists (codes are never
// reissued while a record is held). `put` is the expected-epoch precondition (ADR-0007 →
// `RoomHandoff`): it reads the document, compares its epoch and location with what the writer
// expects, and commits the write with the precondition `currentDocument.updateTime` set to the
// version it read, so a write in between makes Firestore refuse it; then it reads and compares
// again. (The precondition goes in a `:commit` body: the emulator ignores it as a PATCH query
// parameter.)
import { decodeFields, encodeFields, type Json } from "./firestore-value.ts";
import { roomRecordSchema } from "./record-schema.ts";
import { RECORD_TTL_MS, type RoomRecord, type RoomStore, isVersion, withUnknownFields } from "./types.ts";

export interface FirestoreStoreOptions {
  readonly projectId: string;
  readonly lineage: string;
  /** `https://firestore.googleapis.com`, or `http://<FIRESTORE_EMULATOR_HOST>` for the emulator. */
  readonly endpoint: string;
  /** An OAuth access token for each request; `null` sends none (the emulator). */
  readonly token: () => Promise<string | null>;
  readonly fetch?: typeof fetch;
}

/** How often `put` reads again after Firestore refused a write because the document changed. */
const PUT_ATTEMPTS = 3;

interface StoredDocument {
  readonly record: RoomRecord;
  readonly updateTime: string;
}

export function firestoreRoomStore(options: FirestoreStoreOptions): RoomStore {
  const request = options.fetch ?? fetch;
  const database = `projects/${encodeURIComponent(options.projectId)}/databases/(default)/documents`;
  const collection = `${database}/lineages/${encodeURIComponent(options.lineage)}/rooms`;
  const url = (path: string) => `${options.endpoint}/v1/${path}`;
  const documentPath = (code: string) => `${collection}/${encodeURIComponent(code)}`;

  async function call(method: string, path: string, body?: unknown): Promise<Response> {
    const token = await options.token();
    return request(url(path), {
      method,
      headers: {
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  async function read(code: string): Promise<StoredDocument | null> {
    const response = await call("GET", documentPath(code));
    if (response.status === 404) return null;
    if (!response.ok) throw await failure(response, "get");
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null || !("updateTime" in body) || typeof body.updateTime !== "string")
      throw new Error("Firestore get returned no document");
    const { expireAt: _expireAt, ...fields } = decodeFields("fields" in body ? body.fields : undefined);
    return { record: roomRecordSchema.parse(fields), updateTime: body.updateTime };
  }

  return {
    create: async (record) => {
      const response = await call("POST", `${collection}?documentId=${encodeURIComponent(record.code)}`, {
        fields: toFields(record),
      });
      if (response.status === 409) return false;
      if (!response.ok) throw await failure(response, "create");
      return true;
    },
    get: async (code) => (await read(code))?.record ?? null,
    put: async (record, expected) => {
      for (let attempt = 0; attempt < PUT_ATTEMPTS; attempt++) {
        const stored = await read(record.code);
        if (stored === null || !isVersion(stored.record, expected)) return false;
        const response = await call("POST", `${database}:commit`, {
          writes: [
            {
              update: { name: documentPath(record.code), fields: toFields(withUnknownFields(stored.record, record)) },
              currentDocument: { updateTime: stored.updateTime },
            },
          ],
        });
        if (response.ok) return true;
        // The document changed (or went) since it was read: read it again.
        if (![400, 404, 409].includes(response.status) || !(await isPrecondition(response)))
          throw await failure(response, "write");
      }
      return false;
    },
    deleteExpired: async () => 0,
  };
}

async function failure(response: Response, what: string): Promise<Error> {
  const text = await response.text().catch(() => "");
  return new Error(`Firestore ${what} failed: ${response.status} ${text.slice(0, 300)}`);
}

/** The record's fields, plus `expireAt` (a timestamp) once the room closed: the TTL policy's field. */
function toFields(record: RoomRecord) {
  const plain: { [key: string]: Json } = JSON.parse(JSON.stringify(record));
  return encodeFields(
    record.closedAt === null ? plain : { ...plain, expireAt: new Date(record.closedAt + RECORD_TTL_MS) },
  );
}

/** Whether Firestore refused a write over its precondition (the document changed or is gone). */
async function isPrecondition(response: Response): Promise<boolean> {
  if (response.status === 404) return true;
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  if (typeof body !== "object" || body === null || !("error" in body)) return false;
  const error = body.error;
  if (typeof error !== "object" || error === null || !("status" in error)) return false;
  return error.status === "FAILED_PRECONDITION" || error.status === "ABORTED" || error.status === "ALREADY_EXISTS";
}
