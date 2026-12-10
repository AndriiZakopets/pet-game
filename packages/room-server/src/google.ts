// Google Cloud access from the room servers without SDKs: the runtime service account's access
// token from the metadata server (Cloud Run and the VM both have one), cached until a minute before
// it expires, and object reads from Cloud Storage. Keyless: no credential file exists anywhere.

const METADATA_TOKEN_URL = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";
/** Refresh this long before the token expires. */
const MARGIN_MS = 60_000;

/** An access token getter for the process's service account. */
export function metadataToken(request: typeof fetch = fetch, now: () => number = Date.now): () => Promise<string> {
  let cached: { readonly token: string; readonly until: number } | null = null;
  let pending: Promise<string> | null = null;
  return async () => {
    if (cached !== null && now() < cached.until) return cached.token;
    pending ??= (async () => {
      try {
        const response = await request(METADATA_TOKEN_URL, { headers: { "metadata-flavor": "Google" } });
        if (!response.ok) throw new Error(`metadata server token: ${response.status}`);
        const body: unknown = await response.json();
        if (
          typeof body !== "object" ||
          body === null ||
          !("access_token" in body) ||
          typeof body.access_token !== "string" ||
          !("expires_in" in body) ||
          typeof body.expires_in !== "number"
        )
          throw new Error("metadata server token: unexpected answer");
        cached = { token: body.access_token, until: now() + body.expires_in * 1_000 - MARGIN_MS };
        return body.access_token;
      } finally {
        pending = null;
      }
    })();
    return pending;
  };
}

/** `projects/<p>/zones/<z>/instances/<name>`: the realtime VM (ADR-0007 → Starting the VM). */
export const INSTANCE_PATTERN =
  /^projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/zones\/[a-z]+-[a-z]+[0-9]-[a-z]\/instances\/[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/**
 * Starts a Compute Engine instance (`instances.start`; a no-op while it runs). The standard pool's
 * account may do this on the realtime VM only (infra/modules/realtime-pool → roomRealtimeStarter).
 */
export function instanceStarter(
  instance: string,
  token: () => Promise<string>,
  request: typeof fetch = fetch,
): () => Promise<void> {
  if (!INSTANCE_PATTERN.test(instance)) throw new Error(`not an instance path: ${instance}`);
  return async () => {
    const response = await request(`https://compute.googleapis.com/compute/v1/${instance}/start`, {
      method: "POST",
      headers: { authorization: `Bearer ${await token()}` },
    });
    if (!response.ok) throw new Error(`starting ${instance}: ${response.status} ${await response.text()}`);
  };
}

/** `gs://bucket/path` → bucket and object, or `null` for anything else. */
export function parseGsUrl(url: string): { readonly bucket: string; readonly object: string } | null {
  const match = /^gs:\/\/([a-z0-9][a-z0-9._-]{1,220})\/(.+)$/.exec(url);
  return match?.[1] === undefined || match[2] === undefined ? null : { bucket: match[1], object: match[2] };
}

/** Reads a Cloud Storage object as text; `null` when it does not exist. */
export async function readGcsObject(
  url: string,
  token: () => Promise<string>,
  request: typeof fetch = fetch,
): Promise<string | null> {
  const parsed = parseGsUrl(url);
  if (parsed === null) throw new Error(`not a gs:// URL: ${url}`);
  const response = await request(
    `https://storage.googleapis.com/storage/v1/b/${parsed.bucket}/o/${encodeURIComponent(parsed.object)}?alt=media`,
    { headers: { authorization: `Bearer ${await token()}` } },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`reading ${url}: ${response.status}`);
  return response.text();
}
