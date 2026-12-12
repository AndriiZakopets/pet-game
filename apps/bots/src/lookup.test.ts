import type { LookupAddress } from "node:dns";
import { describe, expect, it } from "vitest";
import { type HostCache, type Resolve, hostCache } from "./lookup.ts";

const V4: LookupAddress = { address: "192.0.2.1", family: 4 };
const V6: LookupAddress = { address: "2001:db8::1", family: 6 };

function counting(answer: (host: string) => Promise<readonly LookupAddress[]>) {
  const asked: string[] = [];
  const resolve: Resolve = (host) => {
    asked.push(host);
    return answer(host);
  };
  return { asked, resolve };
}

function lookupOf(cache: HostCache, host: string, options: Parameters<HostCache["lookup"]>[1]) {
  return new Promise<{ error: NodeJS.ErrnoException | null; address: unknown; family: unknown }>((done) =>
    cache.lookup(host, options, (error, address, family) => done({ error, address, family })),
  );
}

describe("hostCache", () => {
  it("makes no lookup at connection time for a host warmed before", async () => {
    const { asked, resolve } = counting(async () => [V4]);
    const cache = hostCache(resolve);
    await cache.warm("https://b-r2---room-standard-1.europe-central2.run.app");
    expect(asked).toEqual(["b-r2---room-standard-1.europe-central2.run.app"]);

    const answer = await lookupOf(cache, "b-r2---room-standard-1.europe-central2.run.app", {});
    expect(answer).toEqual({ error: null, address: "192.0.2.1", family: 4 });
    expect(asked).toHaveLength(1);
  });

  it("looks a host not warmed up again at each connection, so a new address is seen (#257)", async () => {
    // The realtime VM gets a new address at each boot and rewrites `rt.`'s A record (TTL 60 s).
    let address = V4.address;
    const { asked, resolve } = counting(async () => [{ address, family: 4 }]);
    const cache = hostCache(resolve);
    expect((await lookupOf(cache, "rt.test", {})).address).toBe("192.0.2.1");
    address = "198.51.100.7";
    expect((await lookupOf(cache, "rt.test", {})).address).toBe("198.51.100.7");
    expect(asked).toEqual(["rt.test", "rt.test"]);
  });

  it("answers every address for `all`, and only the family asked for", async () => {
    const cache = hostCache(async () => [V6, V4]);
    expect((await lookupOf(cache, "a.test", { all: true })).address).toEqual([V6, V4]);
    expect(await lookupOf(cache, "a.test", { family: 4 })).toEqual({ error: null, address: "192.0.2.1", family: 4 });
    expect((await lookupOf(cache, "a.test", { family: "IPv6", all: true })).address).toEqual([V6]);
  });

  it("says ENOTFOUND when the host has no address of the family asked for", async () => {
    const cache = hostCache(async () => [V4]);
    const { error } = await lookupOf(cache, "a.test", { family: 6 });
    expect(error?.code).toBe("ENOTFOUND");
  });

  it("keeps no failed lookup, so the next connection asks again", async () => {
    let fail = true;
    const { asked, resolve } = counting(async () => {
      if (fail) throw Object.assign(new Error("getaddrinfo EAI_AGAIN a.test"), { code: "EAI_AGAIN" });
      return [V4];
    });
    const cache = hostCache(resolve);
    await expect(cache.warm("https://a.test")).rejects.toThrow("EAI_AGAIN");
    expect((await lookupOf(cache, "a.test", {})).error?.code).toBe("EAI_AGAIN");
    fail = false;
    expect((await lookupOf(cache, "a.test", {})).address).toBe("192.0.2.1");
    expect(asked).toEqual(["a.test", "a.test", "a.test"]);
  });

  it("warms nothing for an address", async () => {
    const { asked, resolve } = counting(async () => [V4]);
    const cache = hostCache(resolve);
    await cache.warm("http://127.0.0.1:8080");
    await cache.warm("http://[::1]:8080");
    expect(asked).toEqual([]);
  });
});
