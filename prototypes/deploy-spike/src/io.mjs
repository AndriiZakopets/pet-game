// I/O shell: room record store (local files or Firestore REST) and release manifest
// (local file or Cloud Storage). On Google Cloud the access token comes from the
// metadata server, which Cloud Run and Compute Engine both provide.
// Throwaway: part of prototypes/deploy-spike (task-20). Not product code.

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export class Conflict extends Error {}

// ---------- Google access token ----------
let token = null;
async function accessToken() {
  if (token && token.until > Date.now()) return token.value;
  const r = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
    headers: { 'Metadata-Flavor': 'Google' },
  });
  if (!r.ok) throw new Error(`metadata token: ${r.status}`);
  const j = await r.json();
  token = { value: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
  return token.value;
}
const authed = async (url, init = {}) =>
  fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' } });

// ---------- room record store ----------
/** get(code) -> {rec, version} | null; create(code, rec) -> version; update(code, rec, version) -> version. Conflict on a failed precondition. */
export function createStore(env) {
  const lineage = env.LINEAGE ?? 'spike';
  return env.STORE === 'firestore' ? firestoreStore(env.GCP_PROJECT, lineage) : fileStore(env.STORE_DIR ?? '.local/store', lineage);
}

function fileStore(dir, lineage) {
  const file = (code) => path.join(dir, `${lineage}-${code}.json`);
  const lock = async (code, fn) => {
    const l = file(code) + '.lock';
    for (let i = 0; ; i++) {
      try {
        await mkdir(l);
        break;
      } catch {
        if (i > 200) throw new Error('lock timeout');
        await new Promise((r) => setTimeout(r, 5));
      }
    }
    try {
      return await fn();
    } finally {
      await rm(l, { recursive: true, force: true });
    }
  };
  const read = async (code) => {
    try {
      return JSON.parse(await readFile(file(code), 'utf8'));
    } catch {
      return null;
    }
  };
  const write = async (code, doc) => {
    const tmp = `${file(code)}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(doc));
    await rename(tmp, file(code));
  };
  return {
    async get(code) {
      const d = await read(code);
      return d && { rec: d.rec, version: d.version };
    },
    async create(code, rec) {
      await mkdir(dir, { recursive: true });
      return lock(code, async () => {
        if (await read(code)) throw new Conflict('exists');
        await write(code, { version: 1, rec });
        return 1;
      });
    },
    async update(code, rec, version) {
      return lock(code, async () => {
        const d = await read(code);
        if (!d || d.version !== version) throw new Conflict(`version ${d?.version} != ${version}`);
        await write(code, { version: version + 1, rec });
        return version + 1;
      });
    },
  };
}

function firestoreStore(project, lineage) {
  const base = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/lineages/${lineage}/rooms`;
  const body = (rec) => {
    const fields = { json: { stringValue: JSON.stringify(rec) } };
    if (rec.expireAt) fields.expireAt = { timestampValue: rec.expireAt };
    return JSON.stringify({ fields });
  };
  const patch = async (code, rec, precondition) => {
    const r = await authed(`${base}/${code}?${precondition}`, { method: 'PATCH', body: body(rec) });
    if (r.ok) return (await r.json()).updateTime;
    const text = await r.text();
    if ([400, 404, 409, 412].includes(r.status) && /FAILED_PRECONDITION|ALREADY_EXISTS|NOT_FOUND|ABORTED/.test(text)) throw new Conflict(text.slice(0, 200));
    throw new Error(`firestore ${r.status}: ${text.slice(0, 300)}`);
  };
  return {
    async get(code) {
      const r = await authed(`${base}/${code}`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`firestore get ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const d = await r.json();
      return { rec: JSON.parse(d.fields.json.stringValue), version: d.updateTime };
    },
    create: (code, rec) => patch(code, rec, 'currentDocument.exists=false'),
    update: (code, rec, version) => patch(code, rec, `currentDocument.updateTime=${encodeURIComponent(version)}`),
  };
}

// ---------- release manifest ----------
/** MANIFEST = gs://bucket/object or a local file path. */
export async function readManifest(where) {
  if (!where) return null;
  if (where.startsWith('gs://')) {
    const [b, ...obj] = where.slice(5).split('/');
    const r = await authed(`https://storage.googleapis.com/storage/v1/b/${b}/o/${encodeURIComponent(obj.join('/'))}?alt=media`);
    if (!r.ok) throw new Error(`manifest ${r.status}`);
    return r.json();
  }
  return JSON.parse(await readFile(where, 'utf8'));
}
