// The bots' DNS (#223): one answer for the whole run for each host the release harness resolves
// before it needs it. A move sends the bots to a host they have not connected to before
// (room-standard's tag URL `b-<build>---…run.app`); its lookup on a CI runner sometimes waits out the
// stub resolver's 5 s retry, which Form B then measured as a lobby that took over 5 s to resume.
// With the host resolved here before the release, the move itself makes no lookup.
// Only a warmed host is kept: the realtime VM gets a new address at each boot and rewrites `rt.`'s
// A record (TTL 60 s), so an answer kept from before a boot sends the hand-off to an address where
// nothing listens, until the TCP connect gives up (#257). Every other host is looked up per connection.
import { type LookupAddress, lookup as systemLookup } from "node:dns";
import { type LookupFunction, isIP } from "node:net";

/** Every address of `host`, IPv4 and IPv6. */
export type Resolve = (host: string) => Promise<readonly LookupAddress[]>;

export interface HostCache {
  /** For `net`/`tls`/`ws` (`lookup` option): a warmed host from the cache, any other looked up now. */
  readonly lookup: LookupFunction;
  /**
   * Resolves the host of `url` now and keeps the answer for the run, so a later connection to it
   * makes no lookup. Only for a host whose addresses stay the same for the run (a `run.app` host),
   * never the realtime VM's.
   */
  warm(url: string): Promise<void>;
}

const resolveWithSystem: Resolve = async (host) => {
  const { promise, resolve, reject } = Promise.withResolvers<readonly LookupAddress[]>();
  systemLookup(host, { all: true }, (error, addresses) => (error === null ? resolve(addresses) : reject(error)));
  return promise;
};

/**
 * A run's host names. A warmed host's answer is kept for the run (the bots run for minutes; a
 * `run.app` host's addresses do not change within one); a failed warm-up is not kept, so the next
 * connection tries again. A host never warmed is looked up at each connection.
 */
export function hostCache(resolve: Resolve = resolveWithSystem): HostCache {
  const warmed = new Map<string, Promise<readonly LookupAddress[]>>();
  const addressesOf = (host: string): Promise<readonly LookupAddress[]> => warmed.get(host) ?? resolve(host);
  const keep = (host: string): Promise<readonly LookupAddress[]> => {
    const answer = resolve(host);
    warmed.set(host, answer);
    answer.catch(() => {
      if (warmed.get(host) === answer) warmed.delete(host);
    });
    return answer;
  };

  const lookup: LookupFunction = (host, options, callback) => {
    const family = options.family === "IPv4" ? 4 : options.family === "IPv6" ? 6 : (options.family ?? 0);
    const answer = addressesOf(host).then(
      (all) => {
        const matching = family === 0 ? all : all.filter((a) => a.family === family);
        if (matching.length > 0) return { matching };
        const error: NodeJS.ErrnoException = new Error(`getaddrinfo ENOTFOUND ${host}`);
        error.code = "ENOTFOUND";
        return { error };
      },
      (error: NodeJS.ErrnoException) => ({ error }),
    );
    // Called outside the promise chain, so an exception in `callback` is not swallowed.
    const deliver = (result: { matching: readonly LookupAddress[] } | { error: NodeJS.ErrnoException }) => {
      if ("error" in result) callback(result.error, "", 0);
      else if (options.all === true) callback(null, [...result.matching]);
      else callback(null, result.matching[0]?.address ?? "", result.matching[0]?.family ?? 0);
    };
    void answer.then((result) => process.nextTick(deliver, result));
  };

  return {
    lookup,
    warm: async (url) => {
      const host = new URL(url).hostname.replace(/^\[(.*)\]$/, "$1");
      if (isIP(host) === 0) await keep(host); // an address needs no lookup
    },
  };
}
