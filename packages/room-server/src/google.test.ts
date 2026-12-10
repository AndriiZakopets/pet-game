import { describe, expect, it } from "vitest";
import { instanceStarter, metadataToken, parseGsUrl, readGcsObject } from "./google.ts";

const href = (input: Parameters<typeof fetch>[0]) =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

describe("metadataToken", () => {
  it("asks the metadata server once and reuses the token until a minute before it expires", async () => {
    const clock = { now: 0 };
    const calls: string[] = [];
    const token = metadataToken(
      async (input, init) => {
        calls.push(`${href(input)} ${new Headers(init?.headers).get("metadata-flavor")}`);
        return Response.json({ access_token: `t${calls.length}`, expires_in: 3_600, token_type: "Bearer" });
      },
      () => clock.now,
    );
    expect(await Promise.all([token(), token()])).toEqual(["t1", "t1"]);
    expect(calls).toEqual([
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token Google",
    ]);
    clock.now = 3_539_000;
    expect(await token()).toBe("t1");
    clock.now = 3_540_000;
    expect(await token()).toBe("t2");
  });

  it("fails on an error or an unexpected answer, and asks again next time", async () => {
    let answer: Response = new Response("no", { status: 500 });
    const token = metadataToken(async () => answer);
    await expect(token()).rejects.toThrow(/500/);
    answer = Response.json({ access_token: 1 });
    await expect(token()).rejects.toThrow(/unexpected/);
    answer = Response.json({ access_token: "ok", expires_in: 60 });
    expect(await token()).toBe("ok");
  });
});

describe("instanceStarter", () => {
  const vm = "projects/p-nonprod/zones/europe-central2-a/instances/room-realtime";

  it("posts instances.start with the token", async () => {
    const calls: string[] = [];
    const start = instanceStarter(
      vm,
      async () => "tok",
      async (input, init) => {
        calls.push(`${init?.method} ${href(input)} ${new Headers(init?.headers).get("authorization")}`);
        return Response.json({ kind: "compute#operation" });
      },
    );
    await start();
    expect(calls).toEqual([`POST https://compute.googleapis.com/compute/v1/${vm}/start Bearer tok`]);
  });

  it("fails on an error answer and refuses anything but an instance path", async () => {
    const start = instanceStarter(
      vm,
      async () => "tok",
      async () => new Response("denied", { status: 403 }),
    );
    await expect(start()).rejects.toThrow(/403 denied/);
    expect(() => instanceStarter("projects/p/zones/z/instances/x/../../other", async () => "t")).toThrow(
      /instance path/,
    );
  });
});

describe("Cloud Storage reads", () => {
  it("parses gs:// URLs", () => {
    expect(parseGsUrl("gs://p-releases/manifests/pr-7.json")).toEqual({
      bucket: "p-releases",
      object: "manifests/pr-7.json",
    });
    expect(parseGsUrl("https://example.com/x")).toBeNull();
    expect(parseGsUrl("gs://bucket")).toBeNull();
  });

  it("reads an object with the token, and null when it is missing", async () => {
    const seen: string[] = [];
    const request: typeof fetch = async (input, init) => {
      seen.push(`${href(input)} ${new Headers(init?.headers).get("authorization")}`);
      return href(input).includes("missing") ? new Response("", { status: 404 }) : new Response("{}");
    };
    expect(await readGcsObject("gs://bkt/manifests/staging.json", async () => "t", request)).toBe("{}");
    expect(seen).toEqual([
      "https://storage.googleapis.com/storage/v1/b/bkt/o/manifests%2Fstaging.json?alt=media Bearer t",
    ]);
    expect(await readGcsObject("gs://bkt/missing.json", async () => "t", request)).toBeNull();
    await expect(
      readGcsObject(
        "gs://bkt/x",
        async () => "t",
        async () => new Response("", { status: 403 }),
      ),
    ).rejects.toThrow(/403/);
    await expect(readGcsObject("/tmp/x", async () => "t", request)).rejects.toThrow(/gs:/);
  });
});
