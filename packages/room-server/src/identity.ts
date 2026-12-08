// Identity and IP handling in the shell (ADR-0017 → Identity; security-privacy.md → Personal data 4).
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";

/** Rooms keep only this hash of the identity token (ADR-0017). */
export function hashToken(identityToken: string): string {
  return createHash("sha256").update(identityToken, "utf8").digest("hex");
}

const DAY_MS = 86_400_000;

/**
 * Hashes client IPs with a salt that rotates daily and lives only in memory, so rate-limit keys
 * cannot be turned back into addresses and vanish with the process. Neither the IP nor its hash
 * is ever logged or stored.
 */
export function createIpHasher(now: () => number): (ip: string) => string {
  let day = -1;
  let salt = Buffer.alloc(0);
  return (ip) => {
    const today = Math.floor(now() / DAY_MS);
    if (today !== day) {
      day = today;
      salt = randomBytes(16);
    }
    return createHash("sha256").update(salt).update(ip, "utf8").digest("base64url");
  };
}

/**
 * The client's IP. Behind Google's front end (`trustProxy`) it is taken as the last address in
 * `X-Forwarded-For`, the one the front end appends (which entry Cloud Run appends is unverified;
 * the deploy slices of #28 check it before `trustProxy` is turned on). Locally it is the socket's
 * address.
 */
export function clientIp(request: IncomingMessage, trustProxy: boolean): string {
  const forwarded = request.headers["x-forwarded-for"];
  if (trustProxy && typeof forwarded === "string") {
    const last = forwarded.split(",").at(-1)?.trim();
    if (last !== undefined && last !== "") return last;
  }
  return request.socket.remoteAddress ?? "unknown";
}
