// A fake of the few Firestore REST calls the room store makes (get, create with `documentId`, a
// `:commit` of one update with `currentDocument.updateTime`), answering with the status codes and error bodies the REST API
// documents. The contract tests also run against the real emulator when FIRESTORE_EMULATOR_HOST is set.

interface Document {
  readonly fields: unknown;
  readonly updateTime: string;
}

export interface FakeFirestore {
  readonly fetch: typeof fetch;
  readonly documents: Map<string, Document>;
  /** Runs once before the next commit is applied: another writer's change in between. */
  beforeNextCommit(change: () => unknown): void;
  /** Request lines, `METHOD path`. */
  readonly requests: string[];
}

function error(status: number, code: string): Response {
  return Response.json({ error: { code: status, message: code, status: code } }, { status });
}

interface Commit {
  readonly writes: readonly {
    readonly update: { readonly name: string; readonly fields: unknown };
    readonly currentDocument?: { readonly updateTime?: string };
  }[];
}

function isCommit(body: unknown): body is Commit {
  return typeof body === "object" && body !== null && "writes" in body && Array.isArray(body.writes);
}

export function fakeFirestore(): FakeFirestore {
  const documents = new Map<string, Document>();
  const requests: string[] = [];
  let clock = 0;
  let pending: (() => unknown) | null = null;
  const stamp = () => `2026-12-10T00:00:00.${String(++clock).padStart(6, "0")}Z`;

  const fake: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? "GET";
    const path = decodeURIComponent(url.pathname.replace(/^\/v1\//, ""));
    requests.push(`${method} ${path}`);
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const fields = typeof body === "object" && body !== null && "fields" in body ? body.fields : {};

    if (method === "GET") {
      const document = documents.get(path);
      if (document === undefined) return error(404, "NOT_FOUND");
      return Response.json({ name: path, ...document, createTime: document.updateTime });
    }
    if (method === "POST" && path.endsWith(":commit")) {
      const change = pending;
      pending = null;
      await change?.();
      const write = isCommit(body) ? body.writes[0] : undefined;
      if (write === undefined) return error(400, "INVALID_ARGUMENT");
      const name = write.update.name;
      const expected = write.currentDocument?.updateTime;
      const document = documents.get(name);
      if (expected !== undefined && document === undefined) return error(404, "NOT_FOUND");
      if (expected !== undefined && document?.updateTime !== expected) return error(400, "FAILED_PRECONDITION");
      documents.set(name, { fields: write.update.fields, updateTime: stamp() });
      return Response.json({ writeResults: [{ updateTime: documents.get(name)?.updateTime }] });
    }
    if (method === "POST") {
      const name = `${path}/${url.searchParams.get("documentId") ?? ""}`;
      if (documents.has(name)) return error(409, "ALREADY_EXISTS");
      documents.set(name, { fields, updateTime: stamp() });
      return Response.json({ name, ...documents.get(name) });
    }
    return error(400, "INVALID_ARGUMENT");
  };

  return {
    fetch: fake,
    documents,
    requests,
    beforeNextCommit: (change) => {
      pending = change;
    },
  };
}
