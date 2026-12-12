// TEMPORARY diagnostic for #266: loops the restart test on the CI runner and prints phase timings.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { fileRoomStore } from "../src/index.ts";
import { Client, type Harness, createRoom, identity, startServer } from "./harness.ts";

let h: Harness;
const clients: Client[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await h?.close();
});

for (let i = 0; i < 400; i++)
  it(`diag ${i}`, async () => {
    const t0 = performance.now();
    const lap: string[] = [];
    const mark = (n: string) => lap.push(`${n}=${Math.round(performance.now() - t0)}`);
    const dir = await mkdtemp(join(tmpdir(), "rooms-"));
    const logs: string[][] = [];
    try {
      const path = join(dir, "rooms");
      const clock = { now: Date.UTC(2026, 11, 8, 12) };
      h = await startServer({ store: fileRoomStore(path), clock });
      logs.push(h.logs);
      mark("start1");
      const code = await createRoom(h);
      mark("create");
      const who = identity("Оля");
      const first = await Client.ready(h);
      clients.push(first);
      mark("ready");
      await first.join(code, who);
      mark("join");
      first.close();
      for (const c of clients.splice(0)) c.close();
      await h.close();
      mark("close1");
      h = await startServer({ store: fileRoomStore(path), clock });
      logs.push(h.logs);
      mark("start2");
      const again = await Client.ready(h);
      clients.push(again);
      mark("ready2");
      const { message } = await again.join(code, who);
      mark("join2");
      expect(message.type).toBe("room");
    } catch (e) {
      console.log("DIAG-FAIL", i, lap.join(" "), String(e), JSON.stringify(logs));
      throw e;
    } finally {
      await h.close();
      mark("close2");
      await rm(dir, { recursive: true, force: true });
      mark("rm");
      if (performance.now() - t0 > 300) console.log("DIAG-SLOW", i, lap.join(" "));
    }
  });
