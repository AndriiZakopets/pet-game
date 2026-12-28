// Form B's shell calls (form-b.ts → deploy) against a stub deploy.sh: they leave the bots' event
// loop running (#315).
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { deploy, manifestNow } from "./form-b.ts";

const dir = mkdtempSync(join(tmpdir(), "form-b-test-"));

function stub(body: string): void {
  const file = join(dir, "deploy.sh");
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  process.env["DEPLOY_SH"] = file;
}

afterEach(() => {
  delete process.env["DEPLOY_SH"];
});

describe("deploy", () => {
  it("keeps the event loop running while deploy.sh runs, as the bots play in this process (#315)", async () => {
    stub('sleep 0.5; echo "out:$*"');
    let ticks = 0;
    const timer = setInterval(() => ticks++, 20);
    const out = await deploy("main-url", "staging");
    clearInterval(timer);
    expect(out).toBe("out:main-url staging");
    expect(ticks).toBeGreaterThanOrEqual(10);
  });

  it("fails when deploy.sh fails", async () => {
    stub("exit 3");
    await expect(deploy("tags", "staging")).rejects.toThrow(/tags exited 3/);
  });

  it("reads no manifest before the lineage's first release, and the one deploy.sh wrote after", async () => {
    stub("echo 0");
    expect(await manifestNow(dir, "none.json")).toBeNull();
    const manifest = { version: 1, lineage: "staging", deployables: {} };
    stub(`printf '%s' '${JSON.stringify(manifest)}' > "$3"; echo 1798416888628626`);
    expect(await manifestNow(dir, "b.json")).toEqual(manifest);
  });
});
